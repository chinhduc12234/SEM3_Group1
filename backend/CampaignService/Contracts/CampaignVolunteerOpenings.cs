namespace CampaignService.Contracts;

public sealed record CampaignVolunteerOpenings(Guid CampaignId, string CampaignTitle, DateOnly? StartDate,
    DateOnly? EndDate, string Location, CampaignVolunteerOpeningDay[] Days, CampaignVolunteerOpeningGroup[] Groups,
    string? Timezone = null, bool RegistrationOpen = true, bool OperationalWritesClosed = false, bool Online = false,
    DateOnly? RegistrationOpensOn = null, string? LifecycleStatus = null);

public sealed record CampaignVolunteerOpeningDay(Guid Id, DateOnly? Date, string Title, string Location,
    CampaignVolunteerOpeningActivity[] Activities, string Objective = "", OperationsMapPin? MapPin = null,
    bool Approved = true);

public sealed record CampaignVolunteerOpeningActivity(Guid Id, string Title, TimeOnly? Start, TimeOnly? End,
    string Location, string Description, bool ScheduleChanged = false, bool Cancelled = false);

public sealed record CampaignVolunteerOpeningGroup(Guid Id, string Name, string CategoryId, string Category,
    int Target, Guid? DayId, DateOnly? Date, string? DayTitle, Guid? ActivityId, string? ActivityTitle,
    Guid? TeamId, string? TeamName, string? TeamLeaderName, string Notes, bool IsPriority = false, bool RequiresReview = false,
    Guid[]? ActivityIds = null, Guid[]? CancelledActivityIds = null);
