using CampaignService.Contracts;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private static readonly string[] CalendarMilestones =
        ["SUBMIT", "APPROVE", FinalSubmitAction, "FINAL_APPROVE", "PUBLISH", "LAUNCH_STARTED", CloseoutSubmitted, CloseoutApproved, LifecycleChanged];

    public async Task<OwnerCalendarView> OwnerCalendar(Guid org, Guid actor, DateOnly from, DateOnly to, Guid? campaignId,
        CancellationToken ct)
    {
        await access.Require(org, actor, ["OWNER"], ct);
        var (start, end) = new OwnerDashboardPeriod(from, to).Bounds();
        if (to.DayNumber - from.DayNumber > 61) throw new ApiException(400, "Chọn tối đa 62 ngày trên lịch hoạt động.");
        var campaigns = await repository.Query.AsNoTracking().Where(row => row.OrganizationId == org &&
            (!campaignId.HasValue || row.Id == campaignId) && (row.StartDate <= to && row.EndDate >= from ||
                row.OperationsPlan != null || row.Reviews.Any(review => CalendarMilestones.Contains(review.Action) &&
                    review.CreatedAt >= start && review.CreatedAt < end)))
            .Include(row => row.Reviews.Where(review => CalendarMilestones.Contains(review.Action) &&
                review.CreatedAt >= start && review.CreatedAt < end || review.Action == ActivityExecutionAudit ||
                review.Action == TeamExecutionAudit))
            .AsSplitQuery().ToArrayAsync(ct);
        var items = new List<OwnerCalendarEntry>();
        foreach (var campaign in campaigns)
        {
            if (campaign.StartDate is { } first && first >= from && first <= to)
                items.Add(new(campaign.Id, campaign.Id, campaign.Title, campaign.Title, "CAMPAIGN_START", first, null, null));
            if (campaign.EndDate is { } last && last >= from && last <= to && last != campaign.StartDate)
                items.Add(new(campaign.Id, campaign.Id, campaign.Title, campaign.Title, "CAMPAIGN_END", last, null, null));
            var timezone = ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh";
            var activityStates = ExecutionStates(campaign);
            var teamStates = ReadTeamExecutionStates(campaign).Values.ToLookup(state => state.ActivityId);
            if (campaign.OperationsPlan is not null && campaign.OperationsConfirmedAt.HasValue)
                foreach (var day in ReadOperationsPlan(campaign).Days.Where(day =>
                    day.Date >= from && day.Date <= to && IsApprovedExecutionDay(day)))
                    foreach (var activity in day.Activities)
                    {
                        var state = activityStates.GetValueOrDefault(activity.Id)?.Status;
                        var lanes = teamStates[activity.Id].ToArray();
                        var expectedTeams = Math.Max(1, activity.TeamIds.Length);
                        if (state != "CANCELLED" && lanes.Length == expectedTeams && lanes.All(lane => lane.Status is "CANCELLED" or "COMPLETED"))
                            state = lanes.Any(lane => lane.Status == "COMPLETED") ? "COMPLETED" : "CANCELLED";
                        if (state is not ("COMPLETED" or "CANCELLED") && IncidentFieldWritesClosed(campaign))
                            state = campaign.LifecycleStatus == IncidentTerminated ? "CANCELLED" : IncidentSuspended;
                        items.Add(new(activity.Id, campaign.Id, campaign.Title, activity.Title, "ACTIVITY", day.Date!.Value,
                            activity.Start, timezone, state));
                    }
            foreach (var review in campaign.Reviews)
            {
                var local = review.CreatedAt.ToOffset(TimeSpan.FromHours(7));
                items.Add(new(review.Id, campaign.Id, campaign.Title, campaign.Title, review.Action, DateOnly.FromDateTime(local.Date),
                    TimeOnly.FromDateTime(local.DateTime), "Asia/Ho_Chi_Minh"));
            }
        }
        return new(from, to, items.OrderBy(row => row.Date).ThenBy(row => row.Time).ThenBy(row => row.Id).ToArray());
    }
}
