using System.Security.Cryptography;
using System.Text;
using DonationService.Services;
using DonationService.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace DonationService.Controllers;

[ApiController, Route("internal/launch/campaigns/{campaignId:guid}")]
public sealed class InternalDonationLaunchController(DonationLaunchReadiness readiness, DonationDb db, IConfiguration config) : ControllerBase
{
    [HttpGet("goods")]
    public Task<LaunchGoodsSnapshot> Snapshot(Guid campaignId, CancellationToken ct)
    {
        RequireInternal();
        return readiness.Snapshot(campaignId, ct);
    }

    [HttpPost("goods/hold")]
    public async Task<IActionResult> Hold(Guid campaignId, HoldLaunchGoods request, CancellationToken ct)
    {
        RequireInternal();
        await readiness.Hold(campaignId, request, ct);
        return NoContent();
    }

    [HttpPost("goods/release")]
    public async Task<IActionResult> Release(Guid campaignId, HoldLaunchGoods request, CancellationToken ct)
    {
        RequireInternal();
        await readiness.Release(campaignId, request.Token, ct);
        return NoContent();
    }

    [HttpGet("closeout")]
    public Task<DonationCloseoutSnapshot> Closeout(Guid campaignId, CancellationToken ct)
    {
        RequireInternal();
        return readiness.CloseoutSnapshot(campaignId, ct);
    }

    [HttpGet("lifecycle-recipients")]
    public Task<Guid[]> LifecycleRecipients(Guid campaignId, CancellationToken ct)
    {
        RequireInternal();
        return db.InKindPledges.Where(row => row.CampaignId == campaignId && row.Status != "CANCELLED" && row.Status != "REJECTED")
            .Select(row => row.DonorUserId)
            .Union(db.Donations.Where(row => row.CampaignId == campaignId && (row.Status == "CONFIRMED" || row.Status == "PENDING" ||
                row.Status == "OTP_PENDING")).Select(row => row.DonorUserId)).ToArrayAsync(ct);
    }

    [HttpPost("closeout/hold")]
    public Task<DonationCloseoutSnapshot> HoldCloseout(Guid campaignId, DonationCloseoutHoldRequest request, CancellationToken ct)
    {
        RequireInternal();
        return readiness.HoldCloseout(campaignId, request.Token, ct);
    }

    [HttpPost("closeout/release")]
    public async Task<IActionResult> ReleaseCloseout(Guid campaignId, DonationCloseoutHoldRequest request, CancellationToken ct)
    {
        RequireInternal();
        if (request.Token == Guid.Empty) throw new ApiException(400, "Mã giữ bản chốt không hợp lệ.");
        await readiness.Release(campaignId, request.Token, ct);
        return NoContent();
    }

    [HttpPost("closeout/lifecycle-hold")]
    public async Task<IActionResult> HoldLifecycle(Guid campaignId, DonationCloseoutHoldRequest request, CancellationToken ct)
    {
        RequireInternal();
        await readiness.HoldLifecycle(campaignId, request.Token, ct);
        return NoContent();
    }

    private void RequireInternal()
    {
        var key = config["InternalApi:LaunchKey"];
        var given = Request.Headers["X-Launch-Key"].ToString();
        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(given) ||
            !CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(key)),
                SHA256.HashData(Encoding.UTF8.GetBytes(given))))
            throw new ApiException(401, "Yêu cầu nội bộ không hợp lệ.");
    }
}
