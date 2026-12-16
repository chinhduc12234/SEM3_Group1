using CampaignService.Contracts;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<InventoryAccess> InventoryAccess(Guid id, Guid actor, Guid? activityId, bool write, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var finance = HasAssignment(campaign, actor, permission, FinanceRole);
        var overview = finance || permission.Roles.Contains("OWNER") ||
            HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER");

        if (activityId is null)
        {
            if (!overview) throw new ApiException(403, "Bạn chỉ có quyền xem tồn hiện vật tại hoạt động được giao.");
            return new(null, null, finance && campaign.StartedAt.HasValue && !OperationalWritesClosed(campaign) && !IncidentFieldWritesClosed(campaign));
        }

        var activity = ApprovedExecutionDays(campaign).SelectMany(day => day.Activities)
            .SingleOrDefault(item => item.Id == activityId)
            ?? throw new ApiException(404, "Không tìm thấy hoạt động trong chiến dịch.");
        var lead = CanOperateActivity(activity, actor);
        if (!overview && !lead) throw new ApiException(403, "Bạn chưa được phân công bàn giao hiện vật ở hoạt động này.");
        if (write && !finance && !lead) throw new ApiException(403, "Bạn không có quyền ghi bàn giao hiện vật.");
        var canRecord = (finance || lead) && campaign.StartedAt.HasValue && !ActivityCancelled(campaign, activity.Id) &&
            !OperationalWritesClosed(campaign) && !IncidentFieldWritesClosed(campaign);
        if (write && !canRecord) throw new ApiException(409, "Hoạt động hiện không cho phép bàn giao hiện vật.");
        return new(activity.Id, activity.Title, canRecord);
    }
}
