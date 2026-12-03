using System.Security.Claims;
using CampaignService.Contracts;
using CampaignService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CampaignService.Controllers;

[Authorize, ApiController, Route("api/campaigns/{id:guid}/team-expenses")]
public sealed class TeamExpensesController(ICampaignApplication service) : ControllerBase
{
    private Guid Actor => Guid.Parse(User.FindFirstValue("sub")!);

    [HttpGet]
    public Task<TeamExpensesView> List(Guid id, Guid? teamId, Guid? activityId, CancellationToken ct) =>
        service.TeamExpenses(id, teamId, activityId, Actor, ct);

    [HttpPost("teams/{teamId:guid}/activities/{activityId:guid}")]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public Task<TeamExpense> Submit(Guid id, Guid teamId, Guid activityId, [FromForm] Guid requestId,
        [FromForm] string version, [FromForm] string purpose, [FromForm] decimal amount, IFormFile file, CancellationToken ct) =>
        service.SubmitTeamExpense(id, teamId, activityId, requestId, version, purpose, amount, file, Actor, ct);

    [HttpPost("{expenseId:guid}/decision")]
    public Task<TeamExpense> Decide(Guid id, Guid expenseId, ReviewTeamExpense request, CancellationToken ct) =>
        service.DecideTeamExpense(id, expenseId, request, Actor, ct);

    [HttpGet("{expenseId:guid}/evidence")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Evidence(Guid id, Guid expenseId, CancellationToken ct)
    {
        var media = await service.TeamExpenseEvidence(id, expenseId, Actor, ct);
        return File(media.Content, media.ContentType, media.FileName);
    }
}
