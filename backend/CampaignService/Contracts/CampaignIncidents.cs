using System.ComponentModel.DataAnnotations;
using Shared;

namespace CampaignService.Contracts;

public sealed record ReportCampaignIncident(
    [Required] string Version,
    [RegularExpression("^(SAFETY|WEATHER|VENUE|STAFFING|SUPPLIES|OTHER)$")] string Kind,
    [RegularExpression("^(LOW|MEDIUM|HIGH|CRITICAL)$")] string Severity,
    [StringLength(2000, MinimumLength = 10)] string Description,
    DateTimeOffset OccurredAt, [MaxLength(100)] Guid[] ActivityIds, Guid? EvidenceId = null);

public sealed record SubmitIncidentAssessment(
    [Required] string Version,
    [RegularExpression("^(CAMPAIGN_MANAGER|VOLUNTEER_COORDINATOR|FINANCE_MANAGER)$")] string Department,
    [StringLength(2000, MinimumLength = 10)] string Assessment);

public sealed record DecideCampaignIncident([Required] string Version,
    [RegularExpression("^(SUSPEND|RESUME|TERMINATE)$")] string Action,
    [StringLength(2000, MinimumLength = 10)] string Reason);

public sealed record CampaignIncidentAssessment(Guid IncidentId, string Department, string Assessment, Guid SubmittedBy, DateTimeOffset SubmittedAt);
public sealed record CampaignIncidentDecision(Guid IncidentId, string Action, string Reason, Guid DecidedBy, DateTimeOffset DecidedAt);

public sealed record CampaignIncident(Guid Id, string Kind, string Severity, string Description, Guid ReportedBy,
    DateTimeOffset OccurredAt, DateTimeOffset ReportedAt, Guid[] ActivityIds, CampaignIncidentAssessment[] Assessments,
    CampaignIncidentDecision[] Decisions, Guid? EvidenceId = null);

public sealed record CampaignIncidentActivity(Guid Id, DateOnly? Date, string Title);
public sealed record CampaignIncidentEvidence(Guid Id, Guid TeamId, Guid ActivityId, DateTimeOffset SentAt);
public sealed record CampaignIncidentImpact(int? AffectedVolunteers, decimal PlannedExpenses, decimal ActualExpenses,
    DonationCloseoutSnapshot? Donations);

public sealed record CampaignIncidentsView(string Version, bool CanReport, string[] AssessmentDepartments,
    CampaignIncidentActivity[] Activities, CampaignIncident[] Incidents, bool CanDecide, string? LifecycleStatus,
    Guid? SuspendedIncidentId, CampaignIncidentEvidence[] Evidence);
