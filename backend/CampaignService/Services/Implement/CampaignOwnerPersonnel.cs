using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<OwnerPersonnelWork[]> OwnerPersonnel(Guid org, CancellationToken ct)
    {
        var campaigns = await repository.Query.AsNoTracking().Where(row => row.OrganizationId == org &&
                (row.Status == "PUBLISHED" || row.Status == "PLANNING") && row.LifecycleStatus != "CANCELLED")
            .Include(row => row.Assignments.Where(assignment => assignment.RevokedAt == null))
            .Include(row => row.Reviews.Where(review => review.Action == CloseoutBegan || review.Action == CloseoutApproved ||
                review.Action == CloseoutSubmitted || review.Action == CloseoutReturned || review.Action == TeamExecutionAudit ||
                review.Action == ActivityExecutionAudit || review.Action == TeamExecutionEnabled))
            .AsSplitQuery().ToArrayAsync(ct);
        var rows = new List<(Guid User, string? Assignment, string? Status)>();
        foreach (var campaign in campaigns)
        {
            var closed = ExecutionStatus(campaign) == "CLOSED";
            if (!closed)
                foreach (var assignment in campaign.Assignments.Select(row => row.UserId).Distinct())
                    rows.Add((assignment, campaign.Title, null));
            if (campaign.OperationsPlan is null) continue;
            var plan = ReadOperationsPlan(campaign);
            var states = ExecutionStates(campaign);
            var teamStates = ReadTeamExecutionStates(campaign);
            var byTeam = UsesTeamExecution(campaign);
            foreach (var lane in TeamExecutionLanes(plan, plan.Days.Where(IsApprovedExecutionDay).ToArray()))
            foreach (var activity in lane.Days.SelectMany(day => day.Activities))
            {
                var lead = lane.Lead ?? (lane.Id == Guid.Empty ? activity.LeadUserId : null);
                if (lead is not Guid user) continue;
                var state = states.GetValueOrDefault(activity.Id)?.Status;
                var status = byTeam && state != "CANCELLED"
                    ? teamStates.GetValueOrDefault((lane.Id, activity.Id))?.Status : state;
                rows.Add((user, closed ? null : campaign.Title, status ?? "ASSIGNED"));
            }
        }
        return rows.GroupBy(row => row.User).Select(group => new OwnerPersonnelWork(group.Key,
            group.Count(row => row.Status is not null and not "CANCELLED"),
            group.Count(row => row.Status is "IN_PROGRESS" or "EXCEPTION_PENDING"),
            group.Count(row => row.Status == "COMPLETED"),
            group.Select(row => row.Assignment).OfType<string>().Distinct().Order().ToArray())).ToArray();
    }
}
