using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string OperationalReminderAudit = "OPERATIONAL_REMINDER";
    private const string OperationalCompletionAudit = "OPERATIONAL_COMPLETE_NOTICE";
    private static readonly string[] OperationalOfficeRoles = ["CAMPAIGN_MANAGER", "VOLUNTEER_COORDINATOR", "FINANCE_MANAGER"];
    private sealed record OperationalRecipient(Guid UserId, string Audience, Guid? RegistrationId = null);

    public async Task QueueOperationalReminder(Guid id, CancellationToken ct)
    {
        var campaign = await repository.Query.Include(row => row.Assignments).Include(row => row.Reviews).AsSplitQuery()
            .SingleOrDefaultAsync(row => row.Id == id && row.Status == "PUBLISHED" && row.LifecycleStatus == null, ct);
        if (campaign is null || !IsModernPublication(campaign) || OperationalWritesClosed(campaign)) return;

        var now = DateTimeOffset.UtcNow;
        var timezone = ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh";
        var tomorrow = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, TimeZoneInfo.FindSystemTimeZoneById(timezone)).DateTime).AddDays(1);
        var date = tomorrow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var sent = campaign.Reviews.Where(row => row.Action == OperationalReminderAudit && row.Note == date && row.SubmittedSnapshot is not null)
            .SelectMany(row => JsonSerializer.Deserialize<Guid[]>(row.SubmittedSnapshot!, SnapshotJson) ?? []).ToHashSet();

        var states = ExecutionStates(campaign);
        var scheduled = ApprovedExecutionDays(campaign).Where(day => day.Date == tomorrow)
            .Select(day => day with
            {
                Activities = day.Activities.Where(activity =>
                    states.GetValueOrDefault(activity.Id)?.Status is not ("COMPLETED" or "CANCELLED")).ToArray()
            })
            .Where(day => day.Activities.Length > 0).ToArray();
        if (scheduled.Length == 0) return;

        var members = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId);
        var recipients = await OperationalRecipients(campaign, members, scheduled, ct);
        foreach (var userId in sent) recipients.Remove(userId);
        if (recipients.Count == 0) return;
        campaign.UpdatedAt = now;
        Audit(campaign, Guid.Empty, OperationalReminderAudit, date, JsonSerializer.Serialize(recipients.Keys, SnapshotJson));
        QueueOperationalNotices(campaign, recipients, "REMINDER", now, date: tomorrow);
        await repository.Save(ct);
    }

    private async Task QueueOperationalCompletion(Campaign campaign, Guid actor, int activitiesTotal,
        int activitiesCompleted, int activitiesCancelled, CancellationToken ct)
    {
        if (activitiesTotal < 1 || activitiesCompleted + activitiesCancelled != activitiesTotal ||
            campaign.Reviews.Any(row => row.Action == OperationalCompletionAudit))
            return;

        var members = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId);
        var recipients = OperationalOfficeRecipients(campaign, members);
        if (recipients.Count == 0) return;
        var summary = new CampaignOperationalSummary(activitiesTotal, activitiesCompleted, activitiesCancelled);
        Audit(campaign, actor, OperationalCompletionAudit, snapshot: JsonSerializer.Serialize(summary, SnapshotJson));
        QueueOperationalNotices(campaign, recipients, "COMPLETED", DateTimeOffset.UtcNow, summary: summary);
    }

    private static Dictionary<Guid, OperationalRecipient> OperationalOfficeRecipients(Campaign campaign,
        IReadOnlyDictionary<Guid, CampaignMember> members)
    {
        var recipients = members.Values.Where(member => member.Roles.Contains("OWNER"))
            .ToDictionary(member => member.UserId, member => new OperationalRecipient(member.UserId, "OWNER"));
        foreach (var role in OperationalOfficeRoles)
        foreach (var assignment in campaign.Assignments.Where(item => item.Role == role && item.RevokedAt is null))
            if (members.TryGetValue(assignment.UserId, out var member) && member.MembershipId == assignment.MembershipId &&
                member.Roles.Contains(role))
                recipients.TryAdd(member.UserId, new(member.UserId, role));
        return recipients;
    }

    private async Task<Dictionary<Guid, OperationalRecipient>> OperationalRecipients(Campaign campaign,
        IReadOnlyDictionary<Guid, CampaignMember> members, OperationsDay[] days, CancellationToken ct)
    {
        var recipients = OperationalOfficeRecipients(campaign, members);
        var plan = ReadOperationsPlan(campaign);
        var activities = days.SelectMany(day => day.Activities).ToArray();
        var teamIds = activities.SelectMany(activity => activity.TeamIds).ToHashSet();
        var teams = plan.Teams.Where(team => teamIds.Contains(team.Id)).ToArray();
        foreach (var userId in teams.Select(team => team.LeadUserId).OfType<Guid>().Where(members.ContainsKey))
            recipients.TryAdd(userId, new(userId, "TEAM_LEAD"));
        foreach (var userId in teams.SelectMany(team => team.StaffUserIds).Where(members.ContainsKey))
            recipients.TryAdd(userId, new(userId, "FIELD"));
        var operators = activities.SelectMany(activity => new[] { activity.LeadUserId, activity.BackupUserId })
            .OfType<Guid>().Distinct();
        foreach (var userId in operators.Where(members.ContainsKey))
            recipients.TryAdd(userId, new(userId, "ACTIVITY_OPERATOR"));

        var groups = (plan.VolunteerGroups ?? []).Where(group =>
            days.Any(day => day.Activities.Any(activity => group.CoversActivity(day.Id, activity.Id))))
            .Select(group => group.Id).ToArray();
        if (groups.Length == 0) return recipients;
        foreach (var volunteer in await ConfirmedOperationalVolunteers(campaign.Id, groups, ct))
            recipients.TryAdd(volunteer.UserId, new(volunteer.UserId, "VOLUNTEER", volunteer.RegistrationId));
        return recipients;
    }

    private async Task<OperationalVolunteerRecipient[]> ConfirmedOperationalVolunteers(Guid campaignId, Guid[] groups, CancellationToken ct)
    {
        try
        {
            using var response = await clients.CreateClient("launch-volunteer")
                .PostAsJsonAsync($"internal/launch/campaigns/{campaignId}/confirmed-recipients", groups, ct);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<OperationalVolunteerRecipient[]>(ct)
                ?? throw new JsonException("Missing confirmed operational recipients.");
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or JsonException or OperationCanceledException)
        {
            throw new ApiException(503, "Chưa kiểm tra được danh sách tình nguyện đã xác nhận. Vui lòng thử lại.");
        }
    }

    private void QueueOperationalNotices(Campaign campaign, Dictionary<Guid, OperationalRecipient> recipients, string action,
        DateTimeOffset now, DateOnly? date = null, CampaignOperationalSummary? summary = null)
    {
        foreach (var recipient in recipients.Values)
        {
            var eventId = Guid.NewGuid();
            var notice = new CampaignOperationalNotice(action, recipient.Audience, recipient.RegistrationId, date, summary);
            var item = new CampaignAssignmentEvent(eventId, campaign.OrganizationId, campaign.Id, recipient.UserId,
                campaign.Title, [], OperationalNotice: notice);
            db.AssignmentNotifications.Add(new CampaignNotification
            {
                Id = eventId, Payload = JsonSerializer.Serialize(item, SnapshotJson), NextAttemptAt = now
            });
        }
    }
}
