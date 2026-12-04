namespace CampaignService.Contracts;

public sealed record InventoryAccess(Guid? ActivityId, string? ActivityTitle, bool CanRecord);
