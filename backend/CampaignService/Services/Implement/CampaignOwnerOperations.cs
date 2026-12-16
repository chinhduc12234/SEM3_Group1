using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<OwnerOperationsRow[]> OwnerOperations(Guid organizationId, OwnerCampaignScope scope, CancellationToken ct)
    {
        var (start, end) = scope.Period.Bounds();
        var campaigns = await repository.Query.AsNoTracking()
            .Where(row => row.OrganizationId == organizationId && (scope.CampaignId.HasValue
                ? row.Id == scope.CampaignId : row.CreatedAt >= start && row.CreatedAt < end))
            .Include(row => row.Assignments.Where(assignment => assignment.RevokedAt == null))
            .Include(row => row.Reviews.Where(review => review.Action == CloseoutBegan || review.Action == CloseoutReturned ||
                review.Action == CloseoutSubmitted || review.Action == CloseoutApproved ||
                review.Action == TeamExecutionEnabled || review.Action == TeamExecutionAudit || review.Action == ActivityExecutionAudit))
            .AsSplitQuery().OrderBy(row => row.Title).ThenBy(row => row.Id).ToArrayAsync(ct);
        return campaigns.Select(row =>
        {
            var states = ExecutionStates(row);
            var (completed, cancelled) = EffectiveActivityOutcomes(row, states);
            var total = row.OperationsPlan is null ? 0 : ReadOperationsPlan(row).Days.Where(IsApprovedExecutionDay).Sum(day => day.Activities.Length);
            var outcome = PublicOutcome(row);
            return new OwnerOperationsRow(row.Title, OwnerStage(row), row.Assignments.Select(item => item.UserId).Distinct().Count(),
                completed, cancelled, Math.Max(0, total - completed - cancelled), outcome is not null,
                outcome?.ClosedAt, outcome?.VolunteerAttendances, outcome?.ActualExpenses);
        }).ToArray();
    }
}
