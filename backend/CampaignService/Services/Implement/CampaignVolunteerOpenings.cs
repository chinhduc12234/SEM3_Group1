using CampaignService.Contracts;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<CampaignVolunteerOpenings> VolunteerOpenings(Guid id, CancellationToken ct)
    {
        var campaign = await repository.Find(id, ct) ?? throw new ApiException(404, "Không tìm thấy chiến dịch đang tuyển tình nguyện viên.");
        if (!IsModernPublication(campaign) || campaign.OperationsConfirmedAt is null)
            throw new ApiException(404, "Chiến dịch chưa mở đăng ký tình nguyện viên.");

        var plan = ReadOperationsPlan(campaign);
        var concept = ReadConcept(campaign);
        var online = concept?.EventFormat == "ONLINE";
        var changedActivities = ReadExecutionChanges(campaign).Where(change => change.Status == "APPROVED" && change.After is not null)
            .Select(change => change.Before.ActivityId).ToHashSet();
        var activityStates = ExecutionStates(campaign);
        var teamCancellations = ReadTeamExecutionStates(campaign).Values.Where(row => row.Status == "CANCELLED")
            .ToLookup(row => row.TeamId, row => row.ActivityId);
        var days = plan.Days.OrderBy(day => day.Date).Select(day =>
        {
            var approved = IsApprovedExecutionDay(day);
            return new CampaignVolunteerOpeningDay(day.Id, day.Date, day.Title, day.Location,
                day.Activities.Select(activity => new CampaignVolunteerOpeningActivity(
                    activity.Id, activity.Title, activity.Start, activity.End, activity.Location, "",
                    changedActivities.Contains(activity.Id), activityStates.GetValueOrDefault(activity.Id)?.Status == "CANCELLED")).ToArray(),
                approved ? day.Objective : "", approved && !online ? day.MapPin : null, approved);
        }).ToArray();
        var dayById = plan.Days.ToDictionary(day => day.Id);
        var activityById = plan.Days.SelectMany(day => day.Activities).ToDictionary(activity => activity.Id);
        var teamById = plan.Teams.ToDictionary(team => team.Id);
        var recruitingGroups = (plan.VolunteerGroups ?? []).Where(group => group.VolunteerCount > 0).ToArray();
        var hasTeamLeader = recruitingGroups.Any(group => group.TeamId is Guid teamId &&
            teamById.TryGetValue(teamId, out var team) && team.LeadUserId.HasValue);
        var memberNames = hasTeamLeader
            ? (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId, member => member.FullName)
            : new Dictionary<Guid, string>();
        var categoryById = (await ReadVolunteerGroupCategories(ct)).ToDictionary(category => category.Id, category => category.Name, StringComparer.Ordinal);
        var groups = recruitingGroups
            .Select(group =>
            {
                var day = group.ActivityIds is { Length: > 0 }
                    ? plan.Days.OrderBy(item => item.Date).FirstOrDefault(item => item.Activities.Any(a => group.ActivityIds.Contains(a.Id)))
                    : group.DayId is Guid dayId ? dayById.GetValueOrDefault(dayId) : null;
                var activity = group.ActivityIds is { Length: > 0 }
                    ? day?.Activities.Where(a => group.ActivityIds.Contains(a.Id)).OrderBy(a => a.Start).FirstOrDefault()
                    : group.ActivityId is Guid activityId ? activityById.GetValueOrDefault(activityId) : null;
                var team = group.TeamId is Guid teamId ? teamById.GetValueOrDefault(teamId) : null;
                var teamLeaderName = team?.LeadUserId is Guid leadUserId && memberNames.TryGetValue(leadUserId, out var leadName)
                    ? leadName : null;
                return new CampaignVolunteerOpeningGroup(group.Id, group.Name, group.CategoryId,
                    categoryById.GetValueOrDefault(group.CategoryId) ?? group.CategoryId, group.VolunteerCount,
                    day?.Id, day?.Date, day?.Title, activity?.Id, activity?.Title,
                    group.TeamId, team?.Name, teamLeaderName, group.Notes, group.IsPriority, group.RequiresReview, group.ActivityIds,
                    group.TeamId is Guid assignedTeam ? teamCancellations[assignedTeam].ToArray() : null);
            }).ToArray();

        if (groups.Length == 0)
            throw new ApiException(404, "Chiến dịch chưa có nhóm tình nguyện đang tuyển.");

        var timezone = TimeZoneInfo.FindSystemTimeZoneById(concept?.Timezone ?? "Asia/Ho_Chi_Minh");
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, timezone).DateTime);
        var scheduled = !campaign.StartedAt.HasValue && plan.RecruitmentOpensOn > today ? plan.RecruitmentOpensOn : null;
        return new CampaignVolunteerOpenings(campaign.Id, campaign.Title, campaign.StartDate, campaign.EndDate,
            campaign.Location, days, groups, concept?.Timezone, !ParticipationOnHold(campaign) && !campaign.StartedAt.HasValue && scheduled is null,
            OperationalWritesClosed(campaign), online, ParticipationOnHold(campaign) ? null : scheduled, campaign.LifecycleStatus);
    }
}
