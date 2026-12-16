using DonationService.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace DonationService.Controllers;

[ApiController, Route("internal/owner-dashboard/finance")]
public sealed class InternalOwnerFinanceController(DonationDb db, IConfiguration configuration) : ControllerBase
{
    [HttpPost]
    public async Task<OwnerFinanceDonationData> Read(OwnerDashboardScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        var (start, end) = scope.Period.Bounds();
        var ids = scope.CampaignIds;
        var contributions = await db.Donations.AsNoTracking().Where(row => ids.Contains(row.CampaignId)
            && row.Status == "CONFIRMED" && row.ConfirmedAt >= start && row.ConfirmedAt < end)
            .GroupBy(row => new { row.CampaignId, row.BudgetItemId })
            .Select(group => new OwnerCampaignContribution(group.Key.CampaignId, group.Key.BudgetItemId, group.Sum(row => row.Amount), group.Count()))
            .ToArrayAsync(ct);
        var pledges = await db.InKindPledges.AsNoTracking().Where(row => ids.Contains(row.CampaignId) && row.ReceivedQuantity != 0)
            .GroupBy(row => new { row.CampaignId, row.BudgetItemId })
            .Select(group => new OwnerCampaignStock(group.Key.CampaignId, group.Key.BudgetItemId, group.Sum(row => row.ReceivedQuantity), 0))
            .ToArrayAsync(ct);
        var walkIns = await db.InKindReceiptLines.AsNoTracking().Where(row => ids.Contains(row.Receipt.CampaignId) && row.PledgeId == null)
            .GroupBy(row => new { row.Receipt.CampaignId, row.BudgetItemId })
            .Select(group => new OwnerCampaignStock(group.Key.CampaignId, group.Key.BudgetItemId,
                group.Sum(row => row.Receipt.ReversesReceiptId == null ? row.Quantity : -row.Quantity), 0)).ToArrayAsync(ct);
        var handedOver = await db.InKindHandovers.AsNoTracking().Where(row => ids.Contains(row.CampaignId))
            .GroupBy(row => new { row.CampaignId, row.BudgetItemId })
            .Select(group => new OwnerCampaignStock(group.Key.CampaignId, group.Key.BudgetItemId, 0, group.Sum(row => row.Quantity)))
            .ToArrayAsync(ct);
        return new(contributions, pledges.Concat(walkIns).Concat(handedOver).GroupBy(row => (row.CampaignId, row.BudgetItemId))
            .Select(group => new OwnerCampaignStock(group.Key.CampaignId, group.Key.BudgetItemId,
                group.Sum(row => row.Received), group.Sum(row => row.HandedOver))).ToArray());
    }
}
