using System.ComponentModel.DataAnnotations;
using Shared;

namespace CampaignService.Contracts;

public sealed record SubmitCloseoutRequest([Required] string Version, [Required, StringLength(2000, MinimumLength = 5)] string PublicNote,
    [MaxLength(1000)] string? InventoryNote);
public sealed record DecideCloseoutRequest([Required] string Version, Guid SubmissionId, bool Approve, [MaxLength(1000)] string? Note);
public sealed record CloseoutFacts(int CompletedActivities, int CancelledActivities, int StaffAttendances, int VolunteerAttendances,
    int PhotoReports, decimal PlannedExpenses, decimal ActualExpenses, decimal UnplannedExpenses, DonationCloseoutSnapshot Donations);
public sealed record CloseoutSubmission(Guid Id, Guid SubmittedBy, DateTimeOffset SubmittedAt, string PublicNote, string? InventoryNote, CloseoutFacts Facts);
public sealed record CloseoutHistory(string Action, DateTimeOffset At, string Note);
public sealed record CampaignCloseoutView(Guid OrganizationId, string Title, string Version, string Status, bool CanManage, bool CanDecide,
    string[] Blockers, CloseoutFacts Facts, CloseoutSubmission? Submission, CloseoutHistory[] History);
public sealed record PublicExecutionOutcome(string Summary, int CompletedActivities, int CancelledActivities,
    int VolunteerAttendances, decimal ActualExpenses, DateTimeOffset ClosedAt);
