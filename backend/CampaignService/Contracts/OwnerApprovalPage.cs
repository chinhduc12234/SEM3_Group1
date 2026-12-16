namespace CampaignService.Contracts;

public sealed record OwnerApprovalRow(string Id, Guid CampaignId, string Title, string Kind, string State,
    string? RequestedBy, DateTimeOffset RequestedAt, DateTimeOffset? ResolvedAt, string Priority, bool CanAct);

public sealed record OwnerApprovalPage(OwnerApprovalRow[] Items, int TotalCount, int PendingCount, int Page, int PageSize);
