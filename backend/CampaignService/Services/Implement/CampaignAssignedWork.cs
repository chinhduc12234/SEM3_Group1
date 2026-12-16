using CampaignService.Contracts;
using Microsoft.EntityFrameworkCore;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private static readonly string[] FieldRoles = ["OWNER", "ORGANIZATION_MANAGER", "CAMPAIGN_MANAGER",
        "VOLUNTEER_COORDINATOR", "FINANCE_MANAGER", "STAFF", "SURVEY_STAFF"];

    public async Task<AssignedFieldWork> AssignedWork(Guid org, Guid actor, int page, CancellationToken ct)
    {
        await access.Require(org, actor, FieldRoles, ct);
        // Filter by assignment at SQL Server before paginating so other staff plans are never materialized.
        var rows = db.Campaigns.FromSql($"""
            SELECT c.* FROM dbo.Campaigns c
            WHERE c.OrganizationId = {org} AND c.Status = 'PUBLISHED' AND c.OperationsConfirmedAt IS NOT NULL
            AND (EXISTS (
                SELECT 1 FROM OPENJSON(c.OperationsPlan, '$.teams') t
                WHERE TRY_CONVERT(uniqueidentifier, JSON_VALUE(t.value, '$.leadUserId')) = {actor}
                OR EXISTS (
                    SELECT 1 FROM OPENJSON(t.value, '$.staffUserIds') s
                    WHERE TRY_CONVERT(uniqueidentifier, s.value) = {actor}
                )
            ) OR EXISTS (
                SELECT 1 FROM OPENJSON(c.OperationsPlan, '$.days') d
                CROSS APPLY OPENJSON(d.value, '$.activities') a
                WHERE c.StartedAt IS NOT NULL
                AND (JSON_VALUE(d.value, '$.extraReason') IS NULL OR JSON_VALUE(d.value, '$.extraApprovedAt') IS NOT NULL)
                AND (TRY_CONVERT(uniqueidentifier, JSON_VALUE(a.value, '$.leadUserId')) = {actor}
                  OR TRY_CONVERT(uniqueidentifier, JSON_VALUE(a.value, '$.backupUserId')) = {actor})
            ) OR EXISTS (
                SELECT 1 FROM OPENJSON(c.BudgetPlan, '$.receiving.goods.receiverUserIds') receiver
                WHERE TRY_CONVERT(uniqueidentifier, receiver.value) = {actor}
            ))
            """).AsNoTracking();
        const int pageSize = 10;
        var totalCount = await rows.CountAsync(ct);
        var campaigns = await rows.OrderByDescending(row => row.StartDate).ThenBy(row => row.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Include(campaign => campaign.Reviews.Where(row => row.Action == ActivityExecutionAudit || row.Action == TeamExecutionEnabled ||
                row.Action == TeamExecutionAudit ||
                row.Action == CloseoutBegan || row.Action == CloseoutSubmitted || row.Action == CloseoutApproved || row.Action == CloseoutReturned))
            .AsSplitQuery().ToArrayAsync(ct);
        var items = campaigns.Select(campaign =>
        {
            var plan = ReadOperationsPlan(campaign);
            var states = ExecutionStates(campaign);
            var teamStates = ReadTeamExecutionStates(campaign);
            var assigned = plan.Teams.Where(team => team.LeadUserId == actor || team.StaffUserIds.Contains(actor)).ToArray();
            var shifts = (from day in plan.Days
                          from activity in day.Activities
                          from team in assigned
                          where activity.TeamIds.Contains(team.Id)
                          select new AssignedShift(day.Date, activity.Id, activity.Title, activity.Start, activity.End,
                              activity.Location, team.Name, team.LeadUserId == actor ? team.LeadUserId : null,
                              team.LeadUserId == actor ? (plan.VolunteerGroups ?? []).Where(item => item.TeamId == team.Id &&
                                  item.CoversActivity(day.Id, activity.Id) &&
                                  item.VolunteerCount > 0).Select(item => new AssignedTaskGroup(item.Id, item.Name, item.VolunteerCount)).ToArray() : [],
                              states.GetValueOrDefault(activity.Id)?.Status == "CANCELLED" ||
                              teamStates.GetValueOrDefault((team.Id, activity.Id))?.Status == "CANCELLED")).ToArray();
            var canReceive = ReadBudgetPlan(campaign)?.Receiving?.Goods?.ReceiverUserIds?.Contains(actor) == true;
            var canRun = campaign.StartedAt.HasValue && plan.Days.Where(IsApprovedExecutionDay)
                .SelectMany(day => day.Activities).Any(activity => CanOperateActivity(activity, actor));
            var ledTeams = assigned.Where(team => team.LeadUserId == actor).Select(team => team.Id).ToHashSet();
            var canRunTeam = campaign.StartedAt.HasValue && UsesTeamExecution(campaign) &&
                plan.Days.Where(IsApprovedExecutionDay).SelectMany(day => day.Activities)
                    .Any(activity => activity.TeamIds.Any(ledTeams.Contains) ||
                        activity.TeamIds.Length == 0 && CanOperateActivity(activity, actor));
            return new AssignedCampaign(campaign.Id, campaign.Title, shifts, canReceive, canRun,
                OperationalWritesClosed(campaign) || IncidentFieldWritesClosed(campaign), canRunTeam);
        }).ToArray();
        return new(items, totalCount, page, pageSize);
    }
}
