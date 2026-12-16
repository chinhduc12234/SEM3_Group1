using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Contracts;
using OrganizationService.Data;
using OrganizationService.Services;
using Shared;

namespace OrganizationService.Controllers;

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-personnel")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OwnerPersonnelController(OwnerDashboard dashboard, WorkspaceAccess access, IdentityDirectory directory,
    OrganizationDb db) : ControllerBase
{
    [HttpGet]
    public async Task<object> Read(Guid id, CancellationToken ct)
    {
        await access.Require(id, OrganizationActor.From(User), false, "OWNER");
        var workload = await dashboard.Fetch<OwnerPersonnelWork[]>("owner-campaign", $"campaigns/{id}/personnel", new { }, ct);
        if (workload is null) return new { source = "unavailable", items = Array.Empty<object>() };
        var users = workload.Select(row => row.UserId).ToArray();
        var members = await db.Members.AsNoTracking()
            .Where(row => row.OrganizationId == id && row.IsActive && row.UserId.HasValue && users.Contains(row.UserId.Value))
            .Select(row => new { UserId = row.UserId!.Value, row.PersonnelName }).ToDictionaryAsync(row => row.UserId, ct);
        var names = await directory.Read(members.Keys, ct);
        var items = workload.Where(item => members.ContainsKey(item.UserId))
            .Select(item => new
            {
                item.UserId, fullName = members[item.UserId].PersonnelName ?? names.GetValueOrDefault(item.UserId)?.FullName,
                item.Assigned, item.InProgress, item.Completed, item.Campaigns
            }).OrderByDescending(item => item.InProgress).ThenByDescending(item => item.Assigned).ThenBy(item => item.UserId).ToArray();
        return new { source = "available", items };
    }
}
