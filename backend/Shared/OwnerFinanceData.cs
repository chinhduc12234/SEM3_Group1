namespace Shared;

public sealed record OwnerFinanceFilter(OwnerDashboardPeriod Period, Guid? CampaignId, string? Stage);
public sealed record OwnerFinanceCost(string Name, string Category, decimal Estimated, decimal Actual, bool Unplanned);
public sealed record OwnerFinanceTarget(Guid Id, string Name, string Category, decimal Goal, decimal Quantity, string? Unit);
public sealed record OwnerFinanceCampaign(Guid Id, string Title, string Stage, decimal Goal, OwnerFinanceCost[] Costs, OwnerFinanceTarget[] Targets);
public sealed record OwnerCampaignContribution(Guid CampaignId, Guid BudgetItemId, decimal Amount, int Count);
public sealed record OwnerCampaignStock(Guid CampaignId, Guid BudgetItemId, decimal Received, decimal HandedOver);
public sealed record OwnerFinanceDonationData(OwnerCampaignContribution[] Contributions, OwnerCampaignStock[] Stock);
