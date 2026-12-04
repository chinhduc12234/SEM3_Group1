using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using CampaignService.Contracts;
using CampaignService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CampaignService.Controllers;

[Authorize, ApiController, Route("api/campaigns/{id:guid}/team-execution")]
public sealed class CampaignTeamExecutionController(ICampaignApplication service) : ControllerBase
{
    private Guid Actor => Guid.Parse(User.FindFirstValue("sub")!);

    [HttpGet]
    public Task<TeamExecutionView> Get(Guid id, CancellationToken ct) => service.TeamExecution(id, Actor, ct);

    [HttpPost("teams/{teamId:guid}/activities/{activityId:guid}")]
    public Task<TeamExecutionActivity> Update(Guid id, Guid teamId, Guid activityId, TeamActivityCommand request, CancellationToken ct)
        => service.UpdateTeamExecution(id, teamId, activityId, request, Actor, ct);

    [HttpPut("teams/{teamId:guid}/attendance")]
    public Task<TeamAttendanceView> Attendance(Guid id, Guid teamId, RecordTeamAttendance request, CancellationToken ct)
        => service.RecordTeamExecutionAttendance(id, teamId, request, Actor, ct);

    [HttpPost("teams/{teamId:guid}/activities/{activityId:guid}/evidence")]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public Task<TeamExecutionEvidence> Evidence(Guid id, Guid teamId, Guid activityId, [FromForm, Required] IFormFile file,
        [FromForm] Guid reportId, [FromForm, MaxLength(500)] string? note, CancellationToken ct)
        => service.UploadTeamExecutionEvidence(id, teamId, activityId, reportId, note, file, Actor, ct);

    [HttpGet("teams/{teamId:guid}/activities/{activityId:guid}/evidence/{reportId:guid}")]
    public async Task<FileContentResult> Download(Guid id, Guid teamId, Guid activityId, Guid reportId, CancellationToken ct)
    {
        var evidence = await service.DownloadTeamExecutionEvidence(id, teamId, activityId, reportId, Actor, ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(evidence.Content, evidence.ContentType);
    }
}
