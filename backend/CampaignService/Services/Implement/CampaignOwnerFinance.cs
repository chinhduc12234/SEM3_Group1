using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<OwnerFinanceCampaign[]> OwnerFinance(Guid organizationId, OwnerFinanceFilter filter, CancellationToken ct)
    {
        var (start, end) = filter.Period.Bounds();
        var campaigns = await repository.Query.AsNoTracking()
            .Where(row => row.OrganizationId == organizationId && (filter.CampaignId.HasValue
                ? row.Id == filter.CampaignId : row.CreatedAt >= start && row.CreatedAt < end))
            .Include(row => row.Reviews.Where(review => review.Action == CloseoutBegan || review.Action == CloseoutReturned ||
                review.Action == CloseoutSubmitted || review.Action == CloseoutApproved || review.Action == OperationalCompletionAudit ||
                review.Action == RecordUnplannedCost || review.Action == FinalSubmitAction))
            .AsSplitQuery().OrderBy(row => row.Title).ThenBy(row => row.Id).ToArrayAsync(ct);
        return campaigns.Where(row => filter.Stage is null || OwnerStage(row) == filter.Stage).Select(row =>
        {
            var plan = ReadBudgetPlan(row);
            var costs = (plan?.Expenses ?? []).Select(item => new OwnerFinanceCost(item.Name, item.Category,
                item.Quantity * (decimal)item.Days * item.UnitPrice, item.ActualAmount ?? 0, false))
                .Concat(ReadUnplannedExpenses(row)
                    .Select(item => new OwnerFinanceCost(item.Name, item.Category, 0, item.Amount, true))).ToArray();
            var publicPlan = ReadPublicPlan(row);
            var targets = (publicPlan?.FundingTargets ?? []).Concat(publicPlan?.InKindTargets ?? [])
                .GroupBy(item => item.Id).Select(group =>
                {
                    var first = group.First();
                    var goods = group.FirstOrDefault(item => item.AcceptsInKind);
                    return new OwnerFinanceTarget(first.Id, first.Name, first.Category, first.Amount, goods?.Quantity ?? 0, goods?.Unit);
                }).ToArray();
            return new OwnerFinanceCampaign(row.Id, row.Title, OwnerStage(row),
                plan is null ? row.GoalAmount : Totals(plan).FundraisingGoal, costs, targets);
        }).ToArray();
    }
}
