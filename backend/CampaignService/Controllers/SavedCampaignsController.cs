using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using CampaignService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CampaignService.Controllers;

[ApiController, Authorize, Route("api/campaigns/saved"), EnableRateLimiting("organization")]
public sealed class SavedCampaignsController(ICampaignApplication service) : ControllerBase
{
    private Guid Actor => Guid.Parse(User.FindFirstValue("sub")!);

    [HttpGet]
    public Task<object> List([Range(1, 100000)] int page = 1, CancellationToken ct = default) => service.Saved(Actor, page, ct);

    [HttpGet("{id:guid}")]
    public async Task<object> Status(Guid id, CancellationToken ct) => new { saved = await service.IsSaved(Actor, id, ct) };

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Save(Guid id, CancellationToken ct)
    {
        await service.SaveCampaign(Actor, id, ct);
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Remove(Guid id, CancellationToken ct)
    {
        await service.RemoveSavedCampaign(Actor, id, ct);
        return NoContent();
    }
}
