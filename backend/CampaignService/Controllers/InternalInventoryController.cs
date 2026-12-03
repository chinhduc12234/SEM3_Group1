using System.Security.Cryptography;
using System.Text;
using CampaignService.Services;
using Microsoft.AspNetCore.Mvc;

namespace CampaignService.Controllers;

[ApiController, Route("internal/campaigns")]
public sealed class InternalInventoryController(ICampaignApplication service, IConfiguration configuration) : ControllerBase
{
    [HttpGet("{id:guid}/inventory-access/{actor:guid}")]
    public async Task<IActionResult> Access(Guid id, Guid actor, Guid? activityId, bool write, CancellationToken ct)
    {
        var expected = configuration["InternalApi:Key"];
        var supplied = Request.Headers["X-Internal-Key"].ToString();
        if (string.IsNullOrWhiteSpace(expected) || string.IsNullOrWhiteSpace(supplied) ||
            !CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(expected)),
                SHA256.HashData(Encoding.UTF8.GetBytes(supplied)))) return Unauthorized();
        return Ok(await service.InventoryAccess(id, actor, activityId, write, ct));
    }
}
