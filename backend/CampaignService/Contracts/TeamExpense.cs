using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record TeamExpense(Guid Id, Guid TeamId, Guid ActivityId, string TeamName, string ActivityTitle,
    Guid SubmittedBy, string Purpose, decimal Amount, string EvidenceType, DateTimeOffset SubmittedAt,
    string Status, string? ReviewNote = null, DateTimeOffset? ReviewedAt = null);

public sealed record TeamExpensesView(string Version, bool CanSubmit, bool CanReview, TeamExpense[] Items);

public sealed record ReviewTeamExpense([Required] string Version, bool Accept, [MaxLength(1000)] string? Note);
