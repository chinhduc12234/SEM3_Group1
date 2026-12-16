namespace CampaignService.Contracts;

public sealed record OwnerCalendarEntry(Guid Id, Guid CampaignId, string CampaignTitle, string Title, string Kind, DateOnly Date,
    TimeOnly? Time, string? Timezone, string? Status = null);
public sealed record OwnerCalendarView(DateOnly From, DateOnly To, OwnerCalendarEntry[] Entries);
