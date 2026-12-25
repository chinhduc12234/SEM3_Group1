using System.Security.Claims;
using System.ComponentModel.DataAnnotations;
using CampaignService.Contracts;
using CampaignService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.AspNetCore.RateLimiting;

namespace CampaignService.Controllers;

[ApiController, Route("api/campaigns")]
public sealed class CampaignsController(ICampaignApplication service) : ControllerBase
{
    private Guid Actor => Guid.Parse(User.FindFirstValue("sub")!);
    private Guid? OptionalActor => User.Identity?.IsAuthenticated == true ? Actor : null;
    [HttpGet] public Task<object> Public([Range(1, 100000)] int page = 1, [MaxLength(200)] string? search = null, [MaxLength(50)] string? cause = null, CancellationToken ct = default)
        => service.List(null, null, page, search, cause, ct);
    [HttpGet("nearby/areas")]
    public object NearbyAreas() => service.NearbyAreas();

    [HttpGet("nearby")]
    public Task<object> Nearby([FromQuery(Name = "province")] int[] provinces, bool online = false,
        [Range(1, 100000)] int page = 1, CancellationToken ct = default)
        => service.Nearby(provinces, online, page, null, ct);

    [HttpPost("nearby/gps"), RequestSizeLimit(1024), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public Task<object> NearbyGps([FromBody] NearbyGpsRequest request, CancellationToken ct)
        => service.Nearby([], false, request.Page, new(request.Latitude!.Value, request.Longitude!.Value), ct);

    public sealed record NearbyGpsRequest([Required, Range(-90d, 90d)] double? Latitude,
        [Required, Range(-180d, 180d)] double? Longitude, [Range(1, 100000)] int Page = 1);

    [HttpGet("participation-summaries")]
    public Task<CampaignParticipationSummary[]> ParticipationSummaries(
        [FromQuery(Name = "id"), MinLength(1), MaxLength(20)] Guid[] ids, CancellationToken ct) =>
        service.ParticipationSummaries(ids, ct);

    [HttpGet("public/organization/{org:guid}")]
    public Task<object> PublicOrganization(Guid org, [Range(1, 100000)] int page = 1, CancellationToken ct = default)
        => service.List(null, null, page, null, null, ct, publicOrganization: org);

    [Authorize, HttpGet("organization/{org:guid}")]
    public Task<object> Organization(Guid org, [Range(1, 100000)] int page = 1,
        [Range(1, 100)] int pageSize = 5, [MaxLength(200)] string? search = null,
        [MaxLength(30)] string? status = null, bool assigned = false, [MaxLength(30)] string? assignedRole = null,
        [RegularExpression("^(CAMPAIGN|EVENT)$")] string? campaignType = null,
        [MaxLength(30)] string? stage = null, CancellationToken ct = default)
        => service.List(org, Actor, page, search, null, ct, pageSize, status, assigned, assignedRole, campaignType, stage);
    [Authorize, HttpGet("organization/{org:guid}/parent-options")]
    public Task<object> ParentOptions(Guid org, CancellationToken ct) => service.ParentOptions(org, Actor, ct);
    [Authorize, HttpGet("organization/{org:guid}/owner-calendar"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("organization")]
    public Task<OwnerCalendarView> OwnerCalendar(Guid org, [BindRequired] DateOnly from, [BindRequired] DateOnly to,
        Guid? campaignId, CancellationToken ct) => service.OwnerCalendar(org, Actor, from, to, campaignId, ct);
    [Authorize, HttpGet("organization/{org:guid}/owner-approvals"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("organization")]
    public Task<OwnerApprovalPage> OwnerApprovals(Guid org, [MaxLength(200)] string? search,
        [RegularExpression("^(CONCEPT|ASSIGNMENT|FINAL|EXTRA_DAY|SCHEDULE|PUBLICATION|START|CLOSEOUT|LIFECYCLE|INCIDENT)$")] string? kind,
        [RegularExpression("^(PENDING|HANDLED)$")] string state = "PENDING", bool oldestFirst = true,
        [Range(1, 100000)] int page = 1, CancellationToken ct = default) =>
        service.OwnerApprovals(org, Actor, search, kind, state, oldestFirst, page, ct);
    [Authorize, HttpGet("organization/{org:guid}/assigned-work")]
    public Task<AssignedFieldWork> AssignedWork(Guid org, [Range(1, 10_000)] int page = 1, CancellationToken ct = default) =>
        service.AssignedWork(org, Actor, page, ct);
    [HttpGet("{id:guid}")] public Task<CampaignView> Detail(Guid id, CancellationToken ct) => service.Detail(id, OptionalActor, false, ct);
    [Authorize, HttpGet("{id:guid}/manage")] public Task<CampaignView> Manage(Guid id, CancellationToken ct) => service.Detail(id, Actor, true, ct);
    [Authorize, HttpPost("{id:guid}/lifecycle")]
    public Task<CampaignView> ChangeLifecycle(Guid id, CampaignLifecycleRequest request, CancellationToken ct) =>
        service.ChangeLifecycle(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/lifecycle")]
    public Task<CampaignLifecycleControls> LifecycleControls(Guid id, CancellationToken ct) => service.LifecycleControls(id, Actor, ct);
    [Authorize, HttpGet("{id:guid}/incidents"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("organization")]
    public Task<CampaignIncidentsView> Incidents(Guid id, CancellationToken ct) => service.Incidents(id, Actor, ct);
    [Authorize, HttpGet("{id:guid}/incidents/{incidentId:guid}/impact"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("organization")]
    public Task<CampaignIncidentImpact> IncidentImpact(Guid id, Guid incidentId, CancellationToken ct) =>
        service.IncidentImpact(id, incidentId, Actor, ct);
    [Authorize, HttpPost("{id:guid}/incidents")]
    [EnableRateLimiting("organization")]
    public Task<CampaignIncidentsView> ReportIncident(Guid id, ReportCampaignIncident request, CancellationToken ct) =>
        service.ReportIncident(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/incidents/{incidentId:guid}/assessments")]
    [EnableRateLimiting("organization")]
    public Task<CampaignIncidentsView> AssessIncident(Guid id, Guid incidentId, SubmitIncidentAssessment request, CancellationToken ct) =>
        service.AssessIncident(id, incidentId, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/incidents/{incidentId:guid}/decision")]
    [EnableRateLimiting("organization")]
    public Task<CampaignIncidentsView> DecideIncident(Guid id, Guid incidentId, DecideCampaignIncident request, CancellationToken ct) =>
        service.DecideIncident(id, incidentId, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/schedule-change")]
    public Task<ScheduleChangeView> ScheduleChange(Guid id, CancellationToken ct) => service.ScheduleChange(id, Actor, ct);
    [Authorize, HttpPost("{id:guid}/schedule-change")]
    public Task<ScheduleChangeView> ScheduleChange(Guid id, ScheduleChangeRequest request, CancellationToken ct) =>
        service.RequestScheduleChange(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/schedule-change/decision")]
    public Task<ScheduleChangeView> DecideScheduleChange(Guid id, ScheduleChangeDecision request, CancellationToken ct) =>
        service.DecideScheduleChange(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/related")] public Task<object> Related(Guid id, CancellationToken ct) => service.RelatedCampaigns(id, Actor, ct);
    [Authorize, HttpPost] public async Task<IActionResult> Create(CampaignRequest request, CancellationToken ct)
    { var result = await service.Create(request, Actor, ct); return Created($"/api/campaigns/{result.Id}/manage", result); }
    [Authorize, HttpPut("{id:guid}")] public Task<CampaignView> Update(Guid id, CampaignRequest request, CancellationToken ct) => service.Update(id, request, Actor, ct);
    [Authorize, HttpDelete("{id:guid}")] public async Task<IActionResult> Delete(Guid id, VersionRequest request, CancellationToken ct)
    { await service.Delete(id, request.Version, Actor, ct); return NoContent(); }
    [Authorize, HttpPost("{id:guid}/submit")] public Task<CampaignView> Submit(Guid id, VersionRequest request, CancellationToken ct) => service.Submit(id, request.Version, Actor, ct);
    [Authorize, HttpPost("{id:guid}/review")] public Task<CampaignView> Review(Guid id, ReviewRequest request, CancellationToken ct) => service.Review(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/final/submit")]
    public Task<CampaignView> SubmitFinal(Guid id, VersionRequest request, CancellationToken ct) => service.SubmitFinal(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/final/review")]
    public Task<CampaignView> ReviewFinal(Guid id, FinalReviewRequest request, CancellationToken ct) => service.ReviewFinal(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/publish")]
    public Task<CampaignView> Publish(Guid id, VersionRequest request, CancellationToken ct) => service.Publish(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/handover"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("organization")]
    public Task<CampaignHandoverView> Handover(Guid id, CancellationToken ct) => service.Handover(id, Actor, ct);

    [Authorize, HttpPost("{id:guid}/handover")]
    [EnableRateLimiting("organization")]
    public Task<CampaignHandoverView> ChangeHandover(Guid id, CampaignHandoverRequest request, CancellationToken ct) =>
        service.ChangeHandover(id, request, Actor, ct);

    [Authorize, HttpGet("{id:guid}/assignment-candidates")]
    public Task<CampaignMember[]> AssignmentCandidates(Guid id, CancellationToken ct) => service.AssignmentCandidates(id, Actor, ct);
    [Authorize, HttpPut("{id:guid}/assignments")]
    public Task<CampaignView> Assign(Guid id, CampaignAssignmentRequest request, CancellationToken ct) => service.Assign(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/execution")]
    public Task<CampaignExecutionView> Execution(Guid id, CancellationToken ct) => service.Execution(id, Actor, ct);
    [Authorize, HttpGet("{id:guid}/execution/summary")]
    public Task<CampaignCloseoutView> Closeout(Guid id, CancellationToken ct) => service.Closeout(id, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/summary/begin")]
    public Task<CampaignCloseoutView> BeginCloseout(Guid id, VersionRequest request, CancellationToken ct) =>
        service.BeginCloseout(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/summary/submit")]
    public Task<CampaignCloseoutView> SubmitCloseout(Guid id, SubmitCloseoutRequest request, CancellationToken ct) =>
        service.SubmitCloseout(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/summary/decision")]
    public Task<CampaignCloseoutView> DecideCloseout(Guid id, DecideCloseoutRequest request, CancellationToken ct) =>
        service.DecideCloseout(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/execution/changes")]
    public Task<ExecutionChangesView> ExecutionChanges(Guid id, CancellationToken ct) => service.ExecutionChanges(id, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/changes")]
    public Task<ExecutionChangesView> ProposeExecutionChange(Guid id, ProposeExecutionChange request, CancellationToken ct)
        => service.ProposeChange(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/changes/decision")]
    public Task<ExecutionChangesView> DecideExecutionChange(Guid id, DecideExecutionChange request, CancellationToken ct)
        => service.DecideChange(id, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/execution/activities/{activityId:guid}")]
    public Task<ActivityFieldWorkView> ExecutionFieldWork(Guid id, Guid activityId, CancellationToken ct)
        => service.ExecutionFieldWork(id, activityId, Actor, ct);
    [Authorize, HttpPost("{id:guid}/execution/activities/{activityId:guid}")]
    public Task<ActivityExecutionState> UpdateExecution(Guid id, Guid activityId, ActivityExecutionRequest request, CancellationToken ct)
        => service.UpdateExecution(id, activityId, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/operations")]
    public Task<OperationsView> Operations(Guid id, CancellationToken ct) => service.Operations(id, Actor, ct);
    [HttpGet("{id:guid}/volunteer-openings")]
    public Task<CampaignVolunteerOpenings> VolunteerOpenings(Guid id, CancellationToken ct) => service.VolunteerOpenings(id, ct);
    [Authorize, HttpGet("{id:guid}/operations/photo-reports")]
    public Task<ActivityPhotoReport[]> ActivityPhotoReports(Guid id, CancellationToken ct) => service.ActivityPhotoReports(id, Actor, ct);
    [Authorize, HttpPost("{id:guid}/operations/activities/{activityId:guid}/photo-reports"), RequestSizeLimit(5600000)]
    public Task<ActivityPhotoReport> SendActivityPhoto(Guid id, Guid activityId, [FromForm] Guid reportId,
        [FromForm] string? note, IFormFile file, CancellationToken ct) => service.SendActivityPhoto(id, activityId, reportId, note, file, Actor, ct);
    [Authorize, HttpPut("{id:guid}/operations")]
    public Task<OperationsView> SaveOperations(Guid id, CampaignOperationsRequest request, CancellationToken ct) => service.SaveOperations(id, request, Actor, ct);
    [Authorize, HttpPut("{id:guid}/operations/activities/{activityId:guid}/attendance")]
    public Task<OperationsView> SaveAttendance(Guid id, Guid activityId, SaveAttendanceRequest request, CancellationToken ct) =>
        service.SaveAttendance(id, activityId, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/operations/extra-days/{dayId:guid}/approve")]
    public Task<OperationsView> ApproveOperationsDay(Guid id, Guid dayId, VersionRequest request, CancellationToken ct) =>
        service.ApproveOperationsDay(id, dayId, request, Actor, ct);
    [Authorize, HttpGet("{id:guid}/budget")]
    public Task<BudgetView> Budget(Guid id, CancellationToken ct) => service.Budget(id, Actor, ct);
    [Authorize, HttpGet("{id:guid}/budget/receivers")]
    public Task<BudgetReceiverCandidate[]> BudgetReceivers(Guid id, CancellationToken ct) => service.BudgetReceivers(id, Actor, ct);
    [Authorize, HttpPut("{id:guid}/budget")]
    public Task<BudgetView> SaveBudget(Guid id, SaveBudgetRequest request, CancellationToken ct) => service.SaveBudget(id, request, Actor, ct);
    [Authorize, HttpPut("{id:guid}/budget/expenses/{expenseId:guid}/actual")]
    public Task<BudgetView> SaveActualExpense(Guid id, Guid expenseId, SaveActualExpenseRequest request, CancellationToken ct) =>
        service.SaveActualExpense(id, expenseId, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/budget/unplanned-expenses")]
    public Task<BudgetView> AddUnplannedExpense(Guid id, RecordUnplannedExpense request, CancellationToken ct) =>
        service.AddUnplannedExpense(id, request, Actor, ct);
    [Authorize, HttpPost("{id:guid}/media"), RequestSizeLimit(11000000)]
    public Task<CampaignView> Upload(Guid id, [FromForm] string version, [FromForm] string kind, IFormFile file, CancellationToken ct, [FromForm] Guid? replaceId = null) => service.Upload(id, version, kind, file, Actor, ct, replaceId);
    [HttpGet("{id:guid}/media/{mediaId:guid}")]
    public async Task<IActionResult> Media(Guid id, Guid mediaId, CancellationToken ct)
    {
        var media = await service.Download(id, mediaId, OptionalActor, ct);
        Response.Headers.CacheControl = "private, no-store";
        if (media.Kind == "DOCUMENT") return File(media.Content, media.ContentType, media.FileName);
        Response.Headers.ContentDisposition = "inline";
        return File(media.Content, media.ContentType);
    }
}
