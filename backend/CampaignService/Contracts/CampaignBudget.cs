using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record BudgetExpense(Guid Id, string Name, string Category, int Quantity, string Unit, int Days,
    decimal UnitPrice, Guid? ActivityId, string Notes, [MaxLength(2000)] string? PriceBasis = null,
    decimal? ActualAmount = null, [MaxLength(500)] string? ActualNote = null, [MaxLength(40)] string? UnitCode = null);
public sealed record SaveActualExpenseRequest([Required] string Version, decimal? ActualAmount, [MaxLength(500)] string? Note = null);
public sealed record RecordUnplannedExpense([Required] string Version, Guid RequestId,
    [Required, StringLength(200)] string Name, [Required, MaxLength(40)] string Category, decimal Amount,
    Guid? ActivityId, [Required, StringLength(500, MinimumLength = 5)] string Reason);
public sealed record UnplannedExpense(Guid Id, string Name, string Category, decimal Amount, Guid? ActivityId,
    string Reason, DateTimeOffset RecordedAt, Guid RecordedBy);
public sealed record BudgetFunding(Guid Id, string Name, decimal Amount, bool Confirmed, string Notes,
    [MaxLength(40)] string? SourceTypeCode = null, string? SourceTypeName = null);
public sealed record BudgetFundraising(DateOnly? OpensOn, DateOnly? ClosesOn, string Purpose, string[] Categories,
    bool AllowOverGoal, string ShortfallPolicy, string PublicExplanation);
public sealed record BudgetPlan(BudgetExpense[] Expenses, BudgetFunding[] Funding, decimal MinimumAmount,
    string Rationale, string? EventScope, BudgetFundraising Fundraising, BudgetReceiving? Receiving = null);
public sealed record BudgetReceiving(BudgetBank? Bank, BudgetGoods? Goods);
public sealed record BudgetBank([MaxLength(120)] string BankName, [MaxLength(150)] string AccountHolder,
    [MaxLength(40)] string AccountNumber, Guid? QrMediaId, [MaxLength(300)] string TransferNote);
public sealed record BudgetGoods([MaxLength(1000)] string AcceptedItems, [MaxLength(400)] string Address,
    [MaxLength(200)] string ReceivingHours, [MaxLength(160)] string Contact,
    [MaxLength(200)] Guid[]? BudgetItemIds = null, [MaxLength(50)] Guid[]? ReceiverUserIds = null,
    TimeOnly? OpensAt = null, TimeOnly? ClosesAt = null, [Range(1, 1000)] int? AppointmentsPerHour = null);
public sealed record SaveBudgetRequest([Required] string Version, [Required] BudgetPlan Plan, bool Confirm);
public sealed record BudgetCategory(string Id, string Name, bool IsActive);
public sealed record BudgetReceiverCandidate(Guid UserId, string FullName);
public sealed record BudgetActivity(Guid Id, string Title, DateOnly? Date, int StaffNeeded, int VolunteersNeeded, bool Cancelled = false);
public sealed record BudgetTotals(decimal Estimated, decimal ConfirmedFunding, decimal ExpectedFunding, decimal FundraisingGoal);
public sealed record BudgetView(string Version, BudgetPlan? Plan, BudgetTotals? Totals, DateTimeOffset? ConfirmedAt,
    string? ConfirmedByName, bool NeedsReview, bool CanEdit, BudgetCategory[] Categories, BudgetActivity[] Activities, bool OperationsConfirmed,
    bool CanRecordActuals, bool CanRecordUnplanned, UnplannedExpense[] UnplannedExpenses, bool CanViewDonations,
    BudgetCategory[] Units, BudgetCategory[] FundingTypes);
