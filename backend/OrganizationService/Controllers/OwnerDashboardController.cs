using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using OrganizationService.Contracts;
using OrganizationService.Services;

namespace OrganizationService.Controllers;

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-dashboard")]
public sealed class OwnerDashboardController(OwnerDashboard dashboard) : ControllerBase
{
    [HttpGet, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public Task<OwnerDashboardView> Read(Guid id, DateOnly? from, DateOnly? to, CancellationToken ct) =>
        dashboard.Read(id, OrganizationActor.From(User), from, to, ct);
}
