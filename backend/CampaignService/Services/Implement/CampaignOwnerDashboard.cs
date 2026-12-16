using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<OwnerCampaignDashboard> OwnerDashboard(Guid organizationId, OwnerDashboardPeriod period, CancellationToken ct,
        Guid? campaignId = null)
    {
        var (start, end) = period.Bounds();
        var campaigns = await repository.Query.AsNoTracking().Where(c => c.OrganizationId == organizationId &&
                (!campaignId.HasValue || c.Id == campaignId))
            .Include(c => c.Assignments.Where(assignment => assignment.RevokedAt == null))
            .Include(c => c.Reviews.Where(review =>
                review.Action == CloseoutBegan || review.Action == CloseoutSubmitted || review.Action == CloseoutReturned ||
                review.Action == CloseoutApproved || review.Action == OperationalCompletionAudit || review.Action == RecordUnplannedCost ||
                review.Action == TeamAttendanceAudit || review.Action == ScheduleProposal || review.Action == ScheduleApprove ||
                review.Action == ScheduleReject))
            .AsSplitQuery().ToArrayAsync(ct);
        var selected = campaigns.Where(c => campaignId.HasValue || (c.CreatedAt >= start && c.CreatedAt < end)).ToArray();
        var budgets = selected.Select(c => (Campaign: c, Plan: ReadBudgetPlan(c))).ToArray();
        var fundingSources = budgets.Where(item => item.Plan is not null).SelectMany(item => item.Plan!.Funding)
            .GroupBy(item => item.SourceTypeCode ?? item.SourceTypeName ?? item.Name)
            .OrderBy(group => group.Key)
            .Select(group => new OwnerFundingAmount(group.Key, group.Where(item => item.Confirmed).Sum(item => item.Amount),
                group.Where(item => !item.Confirmed).Sum(item => item.Amount))).ToArray();

        var work = campaigns.SelectMany(OwnerWork).OrderBy(item => item.Since).ThenBy(item => item.CampaignId).ToArray();
        var pendingIds = work.Select(item => item.CampaignId).ToHashSet();
        var attention = campaigns.Where(c => c.LifecycleStatus == "POSTPONED" || c.BudgetNeedsReview ||
                pendingIds.Contains(c.Id))
            .OrderByDescending(c => c.LifecycleStatus == "POSTPONED").ThenByDescending(c => c.UpdatedAt)
            .ThenBy(c => c.Id).Take(8)
            .Select(c => new OwnerCampaignCard(c.Id, c.Title, c.CampaignType, OwnerStage(c), c.StartDate)).ToArray();
        var attendance = campaigns.SelectMany(c => OwnerAttendance(c, period)).Distinct().ToArray();
        var metrics = new OwnerCampaignMetrics(selected.Count(c => c.CampaignType != "EVENT"), selected.Count(c => c.CampaignType == "EVENT"),
            selected.GroupBy(OwnerStage).OrderBy(group => group.Key)
                .Select(group => new OwnerStageCount(group.Key, group.Count())).ToArray(),
            budgets.Sum(item => item.Plan is null ? item.Campaign.GoalAmount : Totals(item.Plan).FundraisingGoal),
            budgets.Sum(item => item.Plan is null ? 0 : Totals(item.Plan).Estimated),
            budgets.Sum(item => (item.Plan?.Expenses.Sum(expense => expense.ActualAmount ?? 0) ?? 0)
                + ReadUnplannedExpenses(item.Campaign).Sum(expense => expense.Amount)),
            fundingSources, attention, work.Take(8).ToArray(), work.Length, OwnerAlerts(campaigns, work));
        return new(campaigns.Select(c => c.Id).ToArray(), attendance, metrics);
    }

    private static OwnerCampaignAlert[] OwnerAlerts(Campaign[] campaigns, OwnerCampaignWork[] work)
    {
        var now = DateTimeOffset.UtcNow;
        var today = DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(7)).Date);
        var overdue = work.Where(row => now - row.Since >= TimeSpan.FromDays(3)).Select(row => row.CampaignId).ToHashSet();
        var alerts = new List<OwnerCampaignAlert>();
        foreach (var campaign in campaigns)
        {
            var stage = OwnerStage(campaign);
            if (stage is "CLOSED" or "CANCELLED" or "REJECTED" or "DRAFT") continue;
            void Add(string kind, DateOnly? date = null) => alerts.Add(new(campaign.Id, campaign.Title, kind, date));
            if (overdue.Contains(campaign.Id)) Add("REVIEW_DELAY");
            if (ReadBudgetPlan(campaign) is { } budget &&
                budget.Expenses.Sum(item => item.ActualAmount ?? 0) + ReadUnplannedExpenses(campaign).Sum(item => item.Amount) > Totals(budget).Estimated)
                Add("OVER_BUDGET");
            if (stage is "PLANNING" or "RECRUITING" or "RUNNING" or "SUSPENDED" &&
                AssignmentRoles.Any(role => !campaign.Assignments.Any(assignment => assignment.Role == role && assignment.IsPrimary)))
                Add("MISSING_LEAD");
            if (stage is "RUNNING" or "SUSPENDED" && campaign.EndDate is { } end)
            {
                if (end < today) Add("BEHIND_SCHEDULE", end);
                else if (end.DayNumber - today.DayNumber <= 7) Add("DEADLINE_NEAR", end);
            }
            else if (!campaign.StartedAt.HasValue && stage is not ("POSTPONED" or "SUMMARIZING" or "CLOSEOUT_REVIEW") &&
                campaign.StartDate is { } start)
            {
                if (start < today) Add("BEHIND_SCHEDULE", start);
                else if (start.DayNumber - today.DayNumber <= 7) Add("DEADLINE_NEAR", start);
            }
        }
        return alerts.OrderBy(item => item.Kind == "DEADLINE_NEAR").ThenBy(item => item.DueDate).ThenBy(item => item.CampaignId).Take(16).ToArray();
    }

    public async Task<OwnerVolunteerCampaignScope> OwnerVolunteerCampaigns(Guid organizationId, OwnerCampaignScope scope, CancellationToken ct)
    {
        scope.Period.Bounds();
        var campaigns = await repository.Query.AsNoTracking()
            .Where(row => row.OrganizationId == organizationId && row.Status == "PUBLISHED" &&
                (!scope.CampaignId.HasValue || row.Id == scope.CampaignId))
            .Include(row => row.Reviews.Where(review => review.Action == TeamAttendanceAudit || review.Action == CloseoutBegan ||
                review.Action == CloseoutReturned || review.Action == CloseoutSubmitted || review.Action == CloseoutApproved))
            .AsSplitQuery().OrderBy(row => row.Title).ThenBy(row => row.Id).ToArrayAsync(ct);
        return new(campaigns.Select(row => new OwnerVolunteerCampaign(row.Id, row.Title, OwnerStage(row),
            (ReadOperationsPlan(row).VolunteerGroups ?? []).Where(group => group.VolunteerCount > 0)
                .Select(group => new OwnerVolunteerGroup(group.Id, group.Name, group.VolunteerCount,
                    group.MinimumConfirmed ?? (group.IsPriority ? group.VolunteerCount : 0))).ToArray())).ToArray(),
            campaigns.SelectMany(row => OwnerAttendance(row, scope.Period)).Distinct().ToArray());
    }

    private static IEnumerable<OwnerAttendanceMark> OwnerAttendance(Campaign campaign, OwnerDashboardPeriod period) =>
        ReadTeamAttendance(campaign).Values.Where(day => day.Date >= period.From && day.Date <= period.To)
            .SelectMany(day => day.Entries.Where(entry => entry.Status == "PRESENT")
                .Select(entry => new OwnerAttendanceMark(entry.RegistrationId, day.Date)));

    private static string OwnerStage(Campaign campaign) => campaign.StartedAt is null
        ? campaign.LifecycleStatus ?? ManagementStage(campaign) : ManagementStage(campaign);

    private static IEnumerable<OwnerCampaignWork> OwnerWork(Campaign campaign)
    {
        var stage = OwnerStage(campaign);
        var kind = stage switch
        {
            "PENDING_CONCEPT_APPROVAL" => "CONCEPT",
            "CONCEPT_APPROVED" => "ASSIGNMENT",
            FinalPending => "FINAL",
            FinalApproved => "PUBLICATION",
            "CLOSEOUT_REVIEW" => "CLOSEOUT",
            _ => null,
        };
        if (kind is not null)
            yield return new(campaign.Id, campaign.Title, kind, campaign.UpdatedAt);

        if (stage == "PLANNING" && campaign.OperationsPlan is not null &&
            ReadOperationsPlan(campaign).Days.Any(day => !IsApprovedExecutionDay(day)))
            yield return new(campaign.Id, campaign.Title, "EXTRA_DAY", campaign.UpdatedAt);
        if (stage != "CANCELLED" && PendingScheduleChange(campaign) is not null)
            yield return new(campaign.Id, campaign.Title, "SCHEDULE", campaign.UpdatedAt);
    }
}
