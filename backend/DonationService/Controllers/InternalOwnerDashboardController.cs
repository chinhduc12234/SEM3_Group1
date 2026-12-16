using DonationService.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace DonationService.Controllers;

[ApiController, Route("internal/owner-dashboard/donations")]
public sealed class InternalOwnerDashboardController(DonationDb db, IConfiguration configuration) : ControllerBase
{
    [HttpPost]
    public async Task<OwnerDonationMetrics> Read(OwnerDashboardScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        var (start, end) = scope.Period.Bounds();
        var grouped = await db.Donations.AsNoTracking()
            .Where(row => scope.CampaignIds.Contains(row.CampaignId) && row.Status == "CONFIRMED" &&
                row.ConfirmedAt >= start && row.ConfirmedAt < end)
            .GroupBy(row => EF.Functions.AtTimeZone(row.ConfirmedAt!.Value, "SE Asia Standard Time").Date)
            .Select(group => new { Date = group.Key, Amount = group.Sum(row => row.Amount), Count = group.Count() })
            .OrderBy(row => row.Date).ToArrayAsync(ct);
        return new(grouped.Sum(row => row.Amount), grouped.Sum(row => row.Count),
            grouped.Select(row => new OwnerDonationPoint(DateOnly.FromDateTime(row.Date), row.Amount, row.Count)).ToArray());
    }
}
