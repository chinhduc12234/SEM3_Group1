using System.ComponentModel.DataAnnotations;
using Shared;

namespace CampaignService.Contracts;

public sealed record ActivityExecutionRequest([Required] string Version,
    [Required, RegularExpression("^(START|COMPLETE|REOPEN)$")] string Action,
    [MaxLength(2000)] string? Note, [MaxLength(500)] string? OpenTaskReason);

public sealed record ActivityExecutionState(Guid Id, string Status, DateTimeOffset? StartedAt,
    DateTimeOffset? CompletedAt, string? Note, string? OpenTaskReason = null);

public sealed record ActivityExecutionView(Guid Id, string Title, TimeOnly? Start, TimeOnly? End, string Location,
    string? LeadName, string Status, DateTimeOffset? StartedAt, DateTimeOffset? CompletedAt,
    string? Note, bool CanOperate);

public sealed record ExecutionDay(Guid Id, DateOnly? Date, string Title, ActivityExecutionView[] Activities);

public sealed record CampaignExecutionView(Guid OrganizationId, string Title, string Timezone, string Version,
    DateTimeOffset? StartedAt, bool CanReopen, ExecutionDay[] Days, bool CanProposeAny, string Status, bool CanViewSummary);

public sealed record ActivityFieldWorkView(string Version, OperationsActivity Activity, ActivityAttendance? Attendance,
    bool CanRecordAttendance, bool CanSendPhoto, bool CanManageTasks, OpenActivityTask[] OpenTasks,
    ActivityPhotoReport[] Reports, bool CanViewInventory);
