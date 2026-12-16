using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using OrganizationService.Contracts;
using OrganizationService.Services;

namespace OrganizationService.Controllers;

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-volunteers")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OwnerVolunteersController(OwnerDashboard dashboard) : ControllerBase
{
    [HttpGet]
    public Task<OwnerVolunteerView> Read(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId, CancellationToken ct) =>
        dashboard.Volunteers(id, OrganizationActor.From(User), from, to, campaignId, ct);
}
