using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record CampaignLifecycleRequest(
    [Required] string Version,
    [RegularExpression("^(POSTPONE|CANCEL|RESUME)$")] string Action,
    [Required, StringLength(400, MinimumLength = 5)] string Reason,
    DateOnly? ProposedStartDate = null,
    bool ParticipantsNotified = false);

public sealed record CampaignLifecycleView(string Status, string Reason, DateOnly? ProposedStartDate, DateTimeOffset ChangedAt, bool ScheduleMoved = false);
public sealed record CampaignLifecycleControls(string Version, bool CanChange, DateOnly? StartDate, CampaignLifecycleView? Lifecycle);
