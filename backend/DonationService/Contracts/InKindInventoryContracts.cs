using System.ComponentModel.DataAnnotations;

namespace DonationService.Contracts;

public sealed record InKindHandoverRequest(Guid RequestId, Guid ActivityId, Guid BudgetItemId,
    [Range(typeof(decimal), "0.01", "1000000")] decimal Quantity,
    [Required, MaxLength(500)] string Note);

public sealed record InKindStockTarget(Guid BudgetItemId, string Name, string Unit, decimal ReservedQuantity,
    decimal ReceivedQuantity, decimal HandedOverQuantity, decimal RemainingQuantity);

public sealed record InKindHandoverView(Guid Id, Guid ActivityId, string ActivityTitle, Guid BudgetItemId, decimal Quantity,
    string Note, DateTimeOffset RecordedAt, Guid RecordedBy);

public sealed record InKindInventoryView(InKindStockTarget[] Targets, InKindHandoverView[] Handovers, int Page,
    int TotalHandovers, bool CanRecord);

public sealed record StockActivityAccess(Guid? ActivityId, string? ActivityTitle, bool CanRecord);
