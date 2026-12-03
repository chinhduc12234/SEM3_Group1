using System.Security.Cryptography;
using System.Text.Json;
using DonationService.Contracts;
using DonationService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace DonationService.Services;

public sealed class InKindInventoryService(DonationDb db, CampaignDonationClient campaigns,
    FundraisingProgressService progress, DonationLaunchReadiness launch)
{
    private const int PageSize = 20;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<InKindInventoryView> List(Guid campaignId, Guid actor, Guid? activityId, int page, CancellationToken ct)
    {
        var permission = await campaigns.GetStockAccess(campaignId, actor, activityId, false, ct);
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Đang cập nhật hỗ trợ của chiến dịch. Hãy thử lại.");

        var summary = await progress.Summary(context, ct);
        var handedOver = await HandedOverByTarget(db, campaignId, ct);
        var targets = summary.InKindTargets.Select(item =>
        {
            var used = handedOver.GetValueOrDefault(item.BudgetItemId);
            return new InKindStockTarget(item.BudgetItemId, item.Name, item.Unit, item.ReservedQuantity,
                item.ReceivedQuantity, used, item.ReceivedQuantity - used);
        }).ToArray();
        var query = db.InKindHandovers.AsNoTracking().Where(row => row.CampaignId == campaignId);
        if (permission.ActivityId is Guid activity) query = query.Where(row => row.ActivityId == activity);
        var count = await query.CountAsync(ct);
        var records = await query.OrderByDescending(item => item.RecordedAt).ThenByDescending(item => item.Id)
            .Skip((page - 1) * PageSize).Take(PageSize).ToArrayAsync(ct);
        return new(targets, records.Select(View).ToArray(), page, count, permission.CanRecord);
    }

    public async Task<InKindHandoverView> Record(Guid campaignId, Guid actor, InKindHandoverRequest request, CancellationToken ct)
    {
        var note = request.Note.Trim();
        if (request.RequestId == Guid.Empty || request.ActivityId == Guid.Empty || request.BudgetItemId == Guid.Empty ||
            request.Quantity is <= 0 or > 1_000_000 || request.Quantity != decimal.Round(request.Quantity, 2) || note.Length is 0 or > 500)
            throw new ApiException(400, "Chọn hoạt động, hạng mục, số lượng và ghi chú bàn giao hợp lệ.");

        var hash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(request with { Note = note }, Json)));
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Fundraising.{campaignId:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(409, "Đang cập nhật hỗ trợ của chiến dịch. Hãy thử lại.");
        var context = await campaigns.Get(campaignId, ct, includeRecipients: false);
        var existing = await db.InKindHandovers.AsNoTracking()
            .SingleOrDefaultAsync(row => row.CampaignId == campaignId && row.RequestId == request.RequestId, ct);
        if (existing is not null)
        {
            if (existing.RecordedBy != actor || existing.RequestHash != hash)
                throw new ApiException(409, "Mã bàn giao này đã được sử dụng.");
            await campaigns.GetStockAccess(campaignId, actor, request.ActivityId, false, ct);
            return View(existing);
        }

        var permission = await campaigns.GetStockAccess(campaignId, actor, request.ActivityId, true, ct);
        await launch.EnsureEditable(context, ct);
        var summary = await progress.Summary(context, ct);
        var target = summary.InKindTargets.SingleOrDefault(item => item.BudgetItemId == request.BudgetItemId)
            ?? throw new ApiException(404, "Không tìm thấy hạng mục hiện vật trong chiến dịch.");
        var handedOver = await HandedOverByTarget(db, campaignId, ct);
        if (request.Quantity > target.ReceivedQuantity - handedOver.GetValueOrDefault(target.BudgetItemId))
            throw new ApiException(409, "Số bàn giao vượt số hiện vật thực nhận còn lại.");

        var handover = new InKindHandover
        {
            CampaignId = campaignId, ActivityId = request.ActivityId, ActivityTitle = permission.ActivityTitle!,
            BudgetItemId = target.BudgetItemId, Quantity = request.Quantity, Note = note,
            RecordedBy = actor, RecordedAt = DateTimeOffset.UtcNow, RequestId = request.RequestId, RequestHash = hash
        };
        db.InKindHandovers.Add(handover);
        await db.SaveChangesAsync(ct);
        return View(handover);
    }

    internal static Task<Dictionary<Guid, decimal>> HandedOverByTarget(DonationDb db, Guid campaignId, CancellationToken ct) =>
        db.InKindHandovers.AsNoTracking().Where(row => row.CampaignId == campaignId)
            .GroupBy(row => row.BudgetItemId).Select(group => new { Id = group.Key, Quantity = group.Sum(row => row.Quantity) })
            .ToDictionaryAsync(row => row.Id, row => row.Quantity, ct);

    private static InKindHandoverView View(InKindHandover row) => new(row.Id, row.ActivityId, row.ActivityTitle,
        row.BudgetItemId, row.Quantity, row.Note, row.RecordedAt, row.RecordedBy);
}
