namespace DonationService.Data;

public sealed class InKindHandover
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CampaignId { get; set; }
    public Guid ActivityId { get; set; }
    public string ActivityTitle { get; set; } = "";
    public Guid BudgetItemId { get; set; }
    public decimal Quantity { get; set; }
    public string Note { get; set; } = "";
    public Guid RecordedBy { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
    public Guid RequestId { get; set; }
    public string RequestHash { get; set; } = "";
}
