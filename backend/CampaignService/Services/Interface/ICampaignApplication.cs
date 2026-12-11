using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public interface ICampaignApplication
{
    Task<TeamExpensesView> TeamExpenses(Guid id, Guid? teamId, Guid? activityId, Guid actor, CancellationToken ct);
    Task<TeamExpense> SubmitTeamExpense(Guid id, Guid teamId, Guid activityId, Guid requestId, string version,
        string purpose, decimal amount, IFormFile file, Guid actor, CancellationToken ct);
    Task<TeamExpense> DecideTeamExpense(Guid id, Guid expenseId, ReviewTeamExpense request, Guid actor, CancellationToken ct);
    Task<CampaignMedia> TeamExpenseEvidence(Guid id, Guid expenseId, Guid actor, CancellationToken ct);
    Task<LaunchContext> LaunchContext(Guid id, Guid actor, CancellationToken ct);
    Task<Guid[]> ReadyNoticeCandidates(Guid? after, CancellationToken ct);
    Task<LaunchContext?> ReadyNoticeContext(Guid id, CancellationToken ct);
    Task QueueReadyNotice(Guid id, LaunchReadyCommand request, CancellationToken ct);
    Task QueueOperationalReminder(Guid id, CancellationToken ct);
    Task ConfirmLaunch(Guid id, LaunchConfirmCommand request, CancellationToken ct);
    Task<CampaignStarted> StartLaunch(Guid id, LaunchStartCommand request, CancellationToken ct);
    Task<AssignedFieldWork> AssignedWork(Guid org, Guid actor, int page, CancellationToken ct);
    Task<BudgetReceiverCandidate[]> BudgetReceivers(Guid id, Guid actor, CancellationToken ct);
    Task<ScheduleChangeView> ScheduleChange(Guid id, Guid actor, CancellationToken ct);
    Task<ScheduleChangeView> RequestScheduleChange(Guid id, ScheduleChangeRequest request, Guid actor, CancellationToken ct);
    Task<ScheduleChangeView> DecideScheduleChange(Guid id, ScheduleChangeDecision request, Guid actor, CancellationToken ct);
    Task<CampaignView> Create(CampaignRequest r, Guid actor, CancellationToken ct);
    Task<CampaignView> Update(Guid id, CampaignRequest r, Guid actor, CancellationToken ct);
    Task Delete(Guid id, string version, Guid actor, CancellationToken ct);
    Task<CampaignView> Submit(Guid id, string version, Guid actor, CancellationToken ct);
    Task<CampaignView> Review(Guid id, ReviewRequest r, Guid actor, CancellationToken ct);
    Task<CampaignView> SubmitFinal(Guid id, VersionRequest request, Guid actor, CancellationToken ct);
    Task<CampaignView> ReviewFinal(Guid id, FinalReviewRequest request, Guid actor, CancellationToken ct);
    Task<CampaignView> Publish(Guid id, VersionRequest request, Guid actor, CancellationToken ct);
    Task<CampaignMember[]> AssignmentCandidates(Guid id, Guid actor, CancellationToken ct);
    Task<CampaignView> Assign(Guid id, CampaignAssignmentRequest request, Guid actor, CancellationToken ct);
    Task<CampaignExecutionView> Execution(Guid id, Guid actor, CancellationToken ct);
    Task<TeamExecutionView> TeamExecution(Guid id, Guid actor, CancellationToken ct);
    Task<TeamExecutionActivity> UpdateTeamExecution(Guid id, Guid teamId, Guid activityId, TeamActivityCommand request, Guid actor, CancellationToken ct);
    Task<TeamAttendanceView> RecordTeamExecutionAttendance(Guid id, Guid teamId, RecordTeamAttendance request, Guid actor, CancellationToken ct);
    Task<TeamExecutionEvidence> UploadTeamExecutionEvidence(Guid id, Guid teamId, Guid activityId, Guid reportId, string? note,
        IFormFile file, Guid actor, CancellationToken ct);
    Task<CampaignMedia> DownloadTeamExecutionEvidence(Guid id, Guid teamId, Guid activityId, Guid reportId, Guid actor, CancellationToken ct);
    Task<InventoryAccess> InventoryAccess(Guid id, Guid actor, Guid? activityId, bool write, CancellationToken ct);
    Task<(bool Cancelled, bool WritesClosed)> ExecutionActivityPolicy(Guid id, Guid activityId, Guid? teamId, CancellationToken ct);
    Task<CampaignCloseoutView> Closeout(Guid id, Guid actor, CancellationToken ct);
    Task<CampaignCloseoutView> BeginCloseout(Guid id, VersionRequest request, Guid actor, CancellationToken ct);
    Task<CampaignCloseoutView> SubmitCloseout(Guid id, SubmitCloseoutRequest request, Guid actor, CancellationToken ct);
    Task<CampaignCloseoutView> DecideCloseout(Guid id, DecideCloseoutRequest request, Guid actor, CancellationToken ct);
    Task<ExecutionChangesView> ExecutionChanges(Guid id, Guid actor, CancellationToken ct);
    Task<ExecutionChangesView> ProposeChange(Guid id, ProposeExecutionChange request, Guid actor, CancellationToken ct);
    Task<ExecutionChangesView> DecideChange(Guid id, DecideExecutionChange request, Guid actor, CancellationToken ct);
    Task<ActivityFieldWorkView> ExecutionFieldWork(Guid id, Guid activityId, Guid actor, CancellationToken ct);
    Task<ActivityExecutionState> UpdateExecution(Guid id, Guid activityId, ActivityExecutionRequest request, Guid actor, CancellationToken ct);
    Task<OperationsView> Operations(Guid id, Guid actor, CancellationToken ct);
    Task<CampaignVolunteerOpenings> VolunteerOpenings(Guid id, CancellationToken ct);
    Task<CampaignDonationContext> DonationContext(Guid id, bool includeRecipients, CancellationToken ct);
    Task<ActivityPhotoReport[]> ActivityPhotoReports(Guid id, Guid actor, CancellationToken ct);
    Task<ActivityPhotoReport> SendActivityPhoto(Guid id, Guid activityId, Guid reportId, string? note, IFormFile file, Guid actor, CancellationToken ct);
    Task<OperationsView> SaveOperations(Guid id, CampaignOperationsRequest request, Guid actor, CancellationToken ct);
    Task<OperationsView> ApproveOperationsDay(Guid id, Guid dayId, VersionRequest request, Guid actor, CancellationToken ct);
    Task<OperationsView> SaveAttendance(Guid id, Guid activityId, SaveAttendanceRequest request, Guid actor, CancellationToken ct);
    Task<BudgetView> Budget(Guid id, Guid actor, CancellationToken ct);
    Task<BudgetView> SaveBudget(Guid id, SaveBudgetRequest request, Guid actor, CancellationToken ct);
    Task<BudgetView> SaveActualExpense(Guid id, Guid expenseId, SaveActualExpenseRequest request, Guid actor, CancellationToken ct);
    Task<BudgetView> AddUnplannedExpense(Guid id, RecordUnplannedExpense request, Guid actor, CancellationToken ct);
    Task<object> RelatedCampaigns(Guid id, Guid actor, CancellationToken ct);
    Task<object> Saved(Guid actor, int page, CancellationToken ct);
    Task<bool> IsSaved(Guid actor, Guid id, CancellationToken ct);
    Task SaveCampaign(Guid actor, Guid id, CancellationToken ct);
    Task RemoveSavedCampaign(Guid actor, Guid id, CancellationToken ct);
    Task<object> Nearby(int[] provinces, bool online, int page, CancellationToken ct);
    Task<object> List(Guid? org, Guid? actor, int page, string? search, string? cause, CancellationToken ct, int pageSize = 20, string? status = null, bool assigned = false, string? assignedRole = null, string? campaignType = null, string? stage = null, Guid? publicOrganization = null);
    Task<object> ParentOptions(Guid organizationId, Guid actor, CancellationToken ct);
    Task<CampaignView> Detail(Guid id, Guid? actor, bool management, CancellationToken ct);
    Task<CampaignView> Upload(Guid id, string version, string kind, IFormFile file, Guid actor, CancellationToken ct, Guid? replaceId = null);
    Task<CampaignMedia> Download(Guid id, Guid mediaId, Guid? actor, CancellationToken ct);
}
