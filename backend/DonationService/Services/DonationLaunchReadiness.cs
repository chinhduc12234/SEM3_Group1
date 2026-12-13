using System.Security.Cryptography;
using System.Text.Json;
using DonationService.Contracts;
using DonationService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace DonationService.Services;

public sealed class DonationLaunchReadiness(DonationDb db, CampaignDonationClient campaigns, FundraisingProgressService progress)
{
    public async Task<LaunchGoodsSnapshot> Snapshot(Guid campaignId, CancellationToken ct)
    {
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        return await Snapshot(context, ct);
    }

    public async Task Hold(Guid campaignId, HoldLaunchGoods request, CancellationToken ct)
    {
        if (request.Token == Guid.Empty || request.Revision is not { Length: 64 })
            throw new ApiException(400, "Bản chốt hiện vật không hợp lệ.");
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Số thực nhận đang được cập nhật.");
        var active = await db.LaunchGoodsHolds.FindAsync([campaignId], ct);
        if (active is not null && active.ExpiresAt > DateTimeOffset.UtcNow)
            throw new ApiException(409, "Số thực nhận đang được chốt để bắt đầu.");
        if ((await Snapshot(context, ct)).Revision != request.Revision)
            throw new ApiException(409, "Số thực nhận vừa thay đổi. Cần kiểm tra lại.");

        await SaveHold(campaignId, active, request.Token, ct);
    }

    public Task Release(Guid campaignId, Guid token, CancellationToken ct) =>
        db.LaunchGoodsHolds.Where(item => item.CampaignId == campaignId && item.Token == token).ExecuteDeleteAsync(ct);

    public async Task<DonationCloseoutSnapshot> CloseoutSnapshot(Guid campaignId, CancellationToken ct)
    {
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Dữ liệu quyên góp đang được cập nhật. Vui lòng thử lại.");
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        return await CloseoutSnapshot(context, ct);
    }

    public async Task<DonationCloseoutSnapshot> HoldCloseout(Guid campaignId, Guid token, CancellationToken ct)
    {
        if (token == Guid.Empty) throw new ApiException(400, "Mã giữ bản chốt không hợp lệ.");
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Dữ liệu quyên góp đang được cập nhật. Vui lòng thử lại.");
        var active = await db.LaunchGoodsHolds.FindAsync([campaignId], ct);
        if (active is not null && active.Token != token && active.ExpiresAt > DateTimeOffset.UtcNow)
            throw new ApiException(409, "Dữ liệu quyên góp đang được chốt. Vui lòng thử lại sau ít giây.");
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        var snapshot = await CloseoutSnapshot(context, ct);
        await SaveHold(campaignId, active, token, ct);
        return snapshot;
    }

    private async Task SaveHold(Guid campaignId, DonationLaunchGoodsHold? active, Guid token, CancellationToken ct)
    {
        if (active is null)
        {
            active = new DonationLaunchGoodsHold { CampaignId = campaignId };
            db.LaunchGoodsHolds.Add(active);
        }
        active.Token = token;
        active.ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(30);
        await db.SaveChangesAsync(ct);
    }

    // Mutations pass the authoritative context fetched after acquiring the fundraising lock.
    public async Task HoldLifecycle(Guid campaignId, Guid token, CancellationToken ct)
    {
        if (token == Guid.Empty) throw new ApiException(400, "Mã giữ dữ liệu không hợp lệ.");
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Dữ liệu quyên góp đang được cập nhật.");
        var active = await db.LaunchGoodsHolds.FindAsync([campaignId], ct);
        if (active is not null && active.Token != token && active.ExpiresAt > DateTimeOffset.UtcNow)
            throw new ApiException(409, "Dữ liệu quyên góp đang được chốt.");
        await SaveHold(campaignId, active, token, ct);
    }

    public async Task EnsureEditable(CampaignDonationContext context, CancellationToken ct, bool allowLifecycleHold = false)
    {
        if (!allowLifecycleHold && context.LifecycleStatus is not null)
            throw new ApiException(409, "Chiến dịch đang hoãn hoặc đã hủy.");
        if (context.OperationalWritesClosed)
            throw new ApiException(409, "Chương trình đang chờ duyệt tổng kết hoặc đã kết thúc.");
        var now = DateTimeOffset.UtcNow;
        if (await db.LaunchGoodsHolds.AnyAsync(item => item.CampaignId == context.CampaignId && item.ExpiresAt > now, ct))
            throw new ApiException(409, "Dữ liệu quyên góp đang được chốt. Vui lòng thử lại sau ít giây.");
    }

    private async Task<DonationCloseoutSnapshot> CloseoutSnapshot(CampaignDonationContext context, CancellationToken ct)
    {
        var campaignId = context.CampaignId;
        var now = DateTimeOffset.UtcNow;
        var cutoff = now.AddMinutes(-DonationSandboxPaymentService.HoldMinutes);
        var pending = await db.Donations.CountAsync(row => row.CampaignId == campaignId &&
            (row.Status == "PENDING" || row.Status == "OTP_PENDING") && row.CreatedAt > cutoff, ct);
        var confirmed = await db.Donations.Where(row => row.CampaignId == campaignId &&
            row.Status == "CONFIRMED").SumAsync(row => row.Amount, ct);
        var (opens, closesBefore, changedAt) = InKindIntakeService.ReceivingWindow(context);
        var openAppointments = await db.InKindPledges.CountAsync(row => row.CampaignId == campaignId &&
            (row.Status == "PENDING" || row.Status == "APPROVED" && row.ReceivedQuantity < row.Quantity &&
                (row.ExpiresAt == null || row.ExpiresAt > now) &&
                (row.ScheduledAt == null || opens == null || row.ScheduledAt >= opens) &&
                (row.ScheduledAt == null || closesBefore == null || row.ScheduledAt < closesBefore) &&
                (row.ScheduledAt == null || changedAt == null || (row.ReviewedAt ?? row.CreatedAt) >= changedAt)), ct);
        var summary = await progress.Summary(context, ct);
        var handedOver = await InKindInventoryService.HandedOverByTarget(db, campaignId, ct);
        var items = summary.InKindTargets.OrderBy(row => row.BudgetItemId).Select(row =>
        {
            var used = handedOver.GetValueOrDefault(row.BudgetItemId);
            return new DonationCloseoutItem(row.BudgetItemId, row.Name, row.Unit, row.ReceivedQuantity, used,
                row.ReceivedQuantity - used);
        }).ToArray();
        return new(confirmed, pending, openAppointments, items);
    }

    private async Task<LaunchGoodsSnapshot> Snapshot(CampaignDonationContext context, CancellationToken ct)
    {
        var summary = await progress.Summary(context, ct);
        var targets = summary.InKindTargets.OrderBy(item => item.BudgetItemId)
            .Select(item => new LaunchGoodsTarget(item.BudgetItemId, item.ReceivedQuantity, item.TargetQuantity)).ToArray();
        return new(Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(targets))), targets);
    }
}
