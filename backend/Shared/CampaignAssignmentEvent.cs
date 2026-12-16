using System.Text.Json.Serialization;

namespace Shared;

public sealed record CampaignActivityChangeNotice(Guid ActivityId, string ActivityTitle, bool Cancelled);
public sealed record CampaignOperationalSummary(int Total, int Completed, int Cancelled);
public sealed record CampaignOperationalNotice(string Action, string Audience, Guid? RegistrationId = null,
    DateOnly? ScheduledDate = null, CampaignOperationalSummary? Summary = null);
public sealed record OperationalVolunteerRecipient(Guid UserId, Guid RegistrationId);

public sealed record CampaignAssignmentEvent(Guid EventId, Guid OrganizationId, Guid CampaignId, Guid UserId,
    string CampaignTitle, string[] Roles, Guid? ActivityReportId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool CampaignStarted = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool ScheduleChanged = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool CampaignReady = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] CampaignActivityChangeNotice? ActivityChanged = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] CampaignOperationalNotice? OperationalNotice = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DateTimeOffset? SavedRecruitmentObservedAt = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? LifecycleAction = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool RefreshVolunteerWaitlist = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool AssignmentRevoked = false);
