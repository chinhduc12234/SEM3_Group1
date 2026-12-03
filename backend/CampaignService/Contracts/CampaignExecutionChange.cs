using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record ProposeExecutionChange([Required] string Version, Guid ActivityId,
    [Required, RegularExpression("^(RESCHEDULE|CANCEL)$")] string Kind,
    TimeOnly? Start, TimeOnly? End, [MaxLength(400)] string? Location, [Required, StringLength(1000, MinimumLength = 5)] string Reason,
    Guid? TeamId = null, Guid? EvidenceId = null);

public sealed record DecideExecutionChange([Required] string Version, Guid ChangeId, bool Approve);

public sealed record ExecutionChangeSlot(Guid DayId, Guid ActivityId, string Title, DateOnly? Date,
    TimeOnly? Start, TimeOnly? End, string Location);

public sealed record ExecutionChange(Guid Id, string Kind, ExecutionChangeSlot Before, ExecutionChangeSlot? After,
    string Reason, string Status, DateTimeOffset RequestedAt, Guid RequestedBy, DateTimeOffset? DecidedAt = null,
    Guid? DecidedBy = null, string[]? AffectedGroups = null, Guid? TeamId = null, Guid? EvidenceId = null);

public sealed record ExecutionChangesView(string Version, bool CanDecide, ExecutionChange[] Items);
