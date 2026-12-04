namespace Shared;

public sealed record DonationCloseoutHoldRequest(Guid Token);

public sealed record DonationCloseoutItem(Guid BudgetItemId, string Name, string Unit,
    decimal ReceivedQuantity, decimal HandedOverQuantity, decimal RemainingQuantity);

public sealed record DonationCloseoutSnapshot(decimal ConfirmedSandboxAmount, int PendingMoneyCount,
    int OpenAppointmentCount, DonationCloseoutItem[] Items);
