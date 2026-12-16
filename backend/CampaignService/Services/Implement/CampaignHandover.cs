using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string HandoverAudit = "CAMPAIGN_ASSIGNMENT_HANDOVER";

    public async Task<CampaignHandoverView> Handover(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await access.Require(campaign.OrganizationId, actor, ["OWNER"], ct);
        var members = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(row => row.UserId);
        return HandoverView(campaign, members);
    }

    public async Task<CampaignHandoverView> ChangeHandover(Guid id, CampaignHandoverRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await access.Require(campaign.OrganizationId, actor, ["OWNER"], ct);
        Match(campaign, request.Version);
        if (!CanHandover(campaign))
            throw new ApiException(409, "Chỉ bàn giao chiến dịch đã công bố và còn mở điều hành.");
        var reason = request.Reason.Trim();
        if (reason.Length < 5) throw new ApiException(400, "Ghi lý do bàn giao từ 5 ký tự trở lên.");

        var former = campaign.Assignments.SingleOrDefault(item => item.Id == request.AssignmentId && item.RevokedAt is null);
        if (former is null || !AssignmentRoles.Contains(former.Role))
            throw new ApiException(409, "Phân công đã thay đổi. Vui lòng tải lại.");
        var members = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(row => row.UserId);
        if (former.UserId == request.NewUserId || !members.TryGetValue(request.NewUserId, out var member) ||
            !member.Roles.Contains(former.Role))
            throw new ApiException(400, "Người nhận bàn giao phải là thành viên khác đang hoạt động và có đúng vai trò.");

        var existing = campaign.Assignments.FirstOrDefault(item => item.UserId == member.UserId &&
            item.Role == former.Role && item.RevokedAt is null);
        if (existing is not null && (!former.IsPrimary || existing.IsPrimary))
            throw new ApiException(409, "Người này đã được phân công vai trò đó.");
        if (!former.IsPrimary && !campaign.Assignments.Any(item => item.Role == former.Role && item.IsPrimary &&
            item.RevokedAt is null && EligibleLead(item, members)))
            throw new ApiException(409, "Hãy bàn giao người phụ trách chính trước.");

        var now = DateTimeOffset.UtcNow;
        former.RevokedAt = now;
        if (existing is not null) existing.RevokedAt = now;
        var name = member.FullName[..Math.Min(member.FullName.Length, 200)];
        campaign.Assignments.Add(new CampaignAssignment
        {
            CampaignId = id, UserId = member.UserId, MembershipId = member.MembershipId, FullName = name,
            Role = former.Role, IsPrimary = former.IsPrimary, AssignedBy = actor, AssignedAt = now
        });
        if (!campaign.StartedAt.HasValue) campaign.LaunchReadyNotifiedAt = null;
        campaign.UpdatedAt = now;
        var entry = new CampaignHandoverEntry(former.UserId, former.FullName, member.UserId, name, former.Role,
            former.IsPrimary, reason, actor, now);
        Audit(campaign, actor, HandoverAudit, snapshot: JsonSerializer.Serialize(entry, SnapshotJson));
        QueueHandoverNotice(campaign, member.UserId, former.Role, now, revoked: false);
        QueueHandoverNotice(campaign, former.UserId, former.Role, now, revoked: true);
        await repository.Save(ct);
        return HandoverView(campaign, members);
    }

    private static bool CanHandover(Campaign campaign) =>
        IsModernPublication(campaign) && campaign.LifecycleStatus != "CANCELLED" && ExecutionStatus(campaign) != "CLOSED";

    private static bool EligibleLead(CampaignAssignment assignment, Dictionary<Guid, CampaignMember> members) =>
        members.TryGetValue(assignment.UserId, out var member) && member.MembershipId == assignment.MembershipId &&
        member.Roles.Contains(assignment.Role);

    private static CampaignHandoverView HandoverView(Campaign campaign, Dictionary<Guid, CampaignMember> members) =>
        new(Convert.ToBase64String(campaign.Version), CanHandover(campaign),
            campaign.Assignments.Where(item => item.RevokedAt is null && AssignmentRoles.Contains(item.Role))
                .OrderBy(item => item.Role).ThenByDescending(item => item.IsPrimary)
                .Select(item => new CurrentCampaignLead(item.Id, item.UserId, item.FullName, item.Role, item.IsPrimary,
                    EligibleLead(item, members))).ToArray(),
            members.Values.Where(item => item.Roles.Any(AssignmentRoles.Contains)).OrderBy(item => item.FullName)
                .Select(item => new HandoverCandidate(item.UserId, item.FullName, item.Roles.Where(AssignmentRoles.Contains).ToArray())).ToArray(),
            campaign.Reviews.Where(item => item.Action == HandoverAudit)
                .OrderByDescending(item => item.CreatedAt).ThenByDescending(item => item.Id)
                .Select(item => JsonSerializer.Deserialize<CampaignHandoverEntry>(item.SubmittedSnapshot!, SnapshotJson))
                .OfType<CampaignHandoverEntry>().ToArray());

    private void QueueHandoverNotice(Campaign campaign, Guid userId, string role, DateTimeOffset now, bool revoked)
    {
        var id = Guid.NewGuid();
        var message = new CampaignAssignmentEvent(id, campaign.OrganizationId, campaign.Id, userId, campaign.Title, [role],
            AssignmentRevoked: revoked);
        db.AssignmentNotifications.Add(new CampaignNotification
        {
            Id = id, NextAttemptAt = now, Payload = JsonSerializer.Serialize(message, SnapshotJson)
        });
    }
}
