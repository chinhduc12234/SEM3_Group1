using CampaignService.Services;
using Microsoft.AspNetCore.Mvc;
using Shared;

namespace CampaignService.Controllers;

[ApiController, Route("internal/owner-dashboard/campaigns")]
public sealed class InternalOwnerDashboardController(ICampaignApplication service, IConfiguration configuration) : ControllerBase
{
    [HttpPost("{organizationId:guid}/finance")]
    public Task<OwnerFinanceCampaign[]> Finance(Guid organizationId, OwnerFinanceFilter filter, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerFinance(organizationId, filter, ct);
    }

    [HttpPost("{organizationId:guid}")]
    public Task<OwnerCampaignDashboard> Read(Guid organizationId, OwnerCampaignScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerDashboard(organizationId, scope.Period, ct, scope.CampaignId);
    }

    [HttpPost("{organizationId:guid}/operations")]
    public Task<OwnerOperationsRow[]> Operations(Guid organizationId, OwnerCampaignScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerOperations(organizationId, scope, ct);
    }

    [HttpPost("{organizationId:guid}/volunteers")]
    public Task<OwnerVolunteerCampaignScope> Volunteers(Guid organizationId, OwnerCampaignScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerVolunteerCampaigns(organizationId, scope, ct);
    }

    [HttpPost("{organizationId:guid}/audit")]
    public Task<OwnerAuditSource> Audit(Guid organizationId, OwnerAuditFilter filter, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerAudit(organizationId, filter with { Limit = Math.Clamp(filter.Limit, 1, 2001) }, ct);
    }

    [HttpPost("{organizationId:guid}/personnel")]
    public Task<OwnerPersonnelWork[]> Personnel(Guid organizationId, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return service.OwnerPersonnel(organizationId, ct);
    }
}
