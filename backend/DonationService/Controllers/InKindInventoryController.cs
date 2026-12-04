using System.ComponentModel.DataAnnotations;
using DonationService.Contracts;
using DonationService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DonationService.Controllers;

[ApiController, Authorize, Route("api/donations/campaigns/{campaignId:guid}/in-kind")]
public sealed class InKindInventoryController(InKindInventoryService inventory) : ControllerBase
{
    private Guid Actor => DonationActor.From(User).UserId;

    [HttpGet("inventory")]
    public Task<InKindInventoryView> Inventory(Guid campaignId, Guid? activityId,
        [Range(1, 10_000)] int page = 1, CancellationToken ct = default) =>
        inventory.List(campaignId, Actor, activityId, page, ct);

    [HttpPost("handovers")]
    public async Task<IActionResult> Record(Guid campaignId, InKindHandoverRequest request, CancellationToken ct) =>
        Created($"/api/donations/campaigns/{campaignId}/in-kind/inventory?activityId={request.ActivityId}",
            await inventory.Record(campaignId, Actor, request, ct));
}
