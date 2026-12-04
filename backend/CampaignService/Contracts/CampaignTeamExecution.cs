using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record TeamExecutionView(Guid OrganizationId, string Title, string Timezone, string Version,
    DateTimeOffset? StartedAt, string Status, ExecutionTeam[] Teams, bool CanViewSummary, bool TeamExecutionEnabled);

public sealed record ExecutionTeam(Guid Id, string Name, string Description, bool CanOperate, bool CanReviewException,
    TeamAttendanceView Attendance, TeamExecutionDay[] Days);

public sealed record TeamExecutionDay(Guid Id, DateOnly? Date, string Title, string Location, string Description,
    TeamExecutionActivity[] Activities);

public sealed record TeamExecutionActivity(Guid Id, string Title, string Description, TimeOnly? Start, TimeOnly? End,
    string Location, string? LeadName, string Status, DateTimeOffset? StartedAt, DateTimeOffset? CompletedAt,
    string? Note, string? ExceptionReason, TeamExecutionEvidence[] Evidence, Guid[] UsedEvidenceIds, bool CanOperate);

public sealed record TeamActivityCommand([Required] string Version,
    [Required, RegularExpression("^(START|COMPLETE|EXCEPTION|APPROVE_EXCEPTION|REJECT_EXCEPTION)$")] string Action,
    [MaxLength(2000)] string? Note, [MaxLength(500)] string? OpenTaskReason, Guid? EvidenceId);

public sealed record TeamExecutionEvidence(Guid Id, string Note, DateTimeOffset SentAt, string Sender);

public sealed record TeamAttendanceView(DateOnly? Date, DateTimeOffset? RecordedAt, bool CanRecord,
    TeamAttendanceEntry[] Entries);

public sealed record TeamAttendanceEntry(Guid RegistrationId, string FullName, string? Status);

public sealed record TeamAttendanceMark(Guid RegistrationId, [Required, RegularExpression("^(PRESENT|ABSENT)$")] string Status);

public sealed record RecordTeamAttendance([Required] string Version, [Required, MinLength(1), MaxLength(5000)] TeamAttendanceMark[] Entries);
