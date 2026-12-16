namespace Shared;

public sealed record OwnerAuditFilter(OwnerDashboardPeriod Period, Guid? CampaignId, Guid? ActorId,
    string? Action, string? Search, int Limit);
public sealed record OwnerAuditEntry(Guid Id, Guid ActorId, Guid? CampaignId, string? CampaignTitle, string Action, DateTimeOffset At);
public sealed record OwnerAuditSource(OwnerAuditEntry[] Entries, int TotalCount);
public sealed record OwnerPersonnelWork(Guid UserId, int Assigned, int InProgress, int Completed, string[] Campaigns);
