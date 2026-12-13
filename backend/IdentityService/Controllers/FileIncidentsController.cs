using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Shared;

namespace IdentityService.Controllers;

[ApiController, Authorize, Route("api/auth/file-incidents")]
public sealed class FileIncidentsController(FileIncidents incidents) : ControllerBase
{
    [HttpGet("mine")]
    public Task<IActionResult> Mine([FromQuery, Range(1, 100000)] int page = 1, CancellationToken ct = default) =>
        List(Guid.Parse(User.FindFirstValue("sub")!), null, null, page, ct);

    [Authorize(Roles = "ADMIN"), HttpGet("admin")]
    public Task<IActionResult> Admin([FromQuery, RegularExpression("^(campaign|identity|organization)$")] string? service,
        [FromQuery] Guid? scope, [FromQuery, Range(1, 100000)] int page = 1, CancellationToken ct = default) =>
        List(null, service, scope, page, ct);

    private async Task<IActionResult> List(Guid? user, string? service, Guid? scope, int page, CancellationToken ct)
    {
        var (items, total) = await incidents.List(user, service, scope, page, ct);
        return Ok(new { items, total, pageSize = 20 });
    }
}
