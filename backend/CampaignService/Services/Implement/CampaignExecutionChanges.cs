using System.Net.Http.Json;
using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string ChangeProposed = "EXECUTION_CHANGE_PROPOSED";
    private const string ChangeDecided = "EXECUTION_CHANGE_DECIDED";

    public async Task<ExecutionChangesView> ExecutionChanges(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        return VisibleChanges(campaign, permission, actor);
    }

    public async Task<ExecutionChangesView> ProposeChange(Guid id, ProposeExecutionChange request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        EnsureExecutionStarted(campaign);
        EnsureOperationalWritesOpen(campaign);
        EnsureIncidentFieldWritesOpen(campaign);
        Match(campaign, request.Version);
        var day = ApprovedExecutionDays(campaign).SingleOrDefault(item => item.Activities.Any(slot => slot.Id == request.ActivityId))
            ?? throw new ApiException(404, "Không tìm thấy hoạt động.");
        var activity = day.Activities.Single(slot => slot.Id == request.ActivityId);
        if (UsesTeamExecution(campaign))
        {
            if (request.TeamId is not Guid teamId || request.EvidenceId is not Guid evidence)
                throw new ApiException(400, "Chọn đội và gửi ảnh minh chứng trước khi đề xuất đổi lịch.");
            var (lane, _, work) = RequireTeamActivity(campaign, teamId, activity.Id);
            if (!OwnsTeamActivity(lane, work, actor))
                throw new ApiException(403, "Bạn không có quyền cập nhật hoạt động của đội này.");
            if (!TeamHasEvidence(campaign, teamId, activity.Id, evidence) || ReadTeamExecutionHistory(campaign).Any(row => row.EvidenceId == evidence) ||
                ReadExecutionChanges(campaign).Any(change => change.EvidenceId == evidence))
                throw new ApiException(400, "Hãy gửi ảnh minh chứng mới của phần việc này.");
            if (request.Kind == "CANCEL") throw new ApiException(409, "Hãy gửi báo cáo hủy trong công việc theo đội.");
            if (ReadTeamExecutionStates(campaign).Any(row => row.Key.Item2 == activity.Id &&
                    row.Value.Status is "COMPLETED" or "CANCELLED" or "EXCEPTION_PENDING"))
                throw new ApiException(409, "Có đội đã chốt hoặc đang báo thay đổi cho hoạt động này.");
        }
        else if (!CanOperateActivity(activity, actor) && !HasAssignment(campaign, actor, permission, OperationsRole))
            throw new ApiException(403, "Bạn chưa được phân công thay đổi hoạt động.");
        var status = ExecutionStates(campaign).GetValueOrDefault(activity.Id)?.Status;
        if (status is "COMPLETED" or "CANCELLED" || ReadExecutionChanges(campaign).Any(item =>
            item.Before.ActivityId == activity.Id && item.Status == "PENDING"))
            throw new ApiException(409, "Hoạt động đã kết thúc hoặc có đề xuất đang chờ.");
        var reason = request.Reason.Trim();
        if (reason.Length < 5) throw new ApiException(400, "Nhập lý do thay đổi ít nhất 5 ký tự.");
        var before = new ExecutionChangeSlot(day.Id, activity.Id, activity.Title, day.Date, activity.Start, activity.End, activity.Location);
        ExecutionChangeSlot? after = null;
        if (request.Kind == "RESCHEDULE")
        {
            var location = request.Location?.Trim();
            if (request.Start is null || request.End is null || request.Start >= request.End ||
                string.IsNullOrWhiteSpace(location))
                throw new ApiException(400, "Nhập giờ bắt đầu, giờ kết thúc và địa điểm hợp lệ.");
            after = before with { Start = request.Start, End = request.End, Location = location };
            if (after == before) throw new ApiException(400, "Giờ hoặc địa điểm mới phải khác lịch hiện tại.");
            _ = ApplyExecutionSchedule(campaign, after);
        }
        var plan = ReadOperationsPlan(campaign);
        var affected = (plan.VolunteerGroups ?? []).Where(group => group.CoversActivity(day.Id, activity.Id)).Select(group => group.Name)
            .Concat(plan.Teams.Where(team => activity.TeamIds.Contains(team.Id)).Select(team => team.Name)).Distinct().Order().ToArray();
        var change = new ExecutionChange(Guid.NewGuid(), request.Kind, before, after, reason, "PENDING", DateTimeOffset.UtcNow, actor,
            AffectedGroups: affected, TeamId: request.TeamId, EvidenceId: request.EvidenceId);
        SaveExecutionChange(campaign, actor, ChangeProposed, change);
        await repository.Save(ct);
        return VisibleChanges(campaign, permission, actor);
    }

    public async Task<ExecutionChangesView> DecideChange(Guid id, DecideExecutionChange request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        if (!HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER"))
            throw new ApiException(403, "Chỉ quản lý chiến dịch được phân công có thể duyệt thay đổi.");
        EnsureExecutionStarted(campaign);
        EnsureOperationalWritesOpen(campaign);
        EnsureIncidentFieldWritesOpen(campaign);
        Match(campaign, request.Version);
        var change = ReadExecutionChanges(campaign).SingleOrDefault(item => item.Id == request.ChangeId && item.Status == "PENDING")
            ?? throw new ApiException(409, "Đề xuất đã được xử lý hoặc không còn tồn tại.");
        if (request.Approve)
        {
            var states = ExecutionStates(campaign);
            var current = states.GetValueOrDefault(change.Before.ActivityId);
            if (current?.Status is "COMPLETED" or "CANCELLED")
                throw new ApiException(409, "Hoạt động đã kết thúc hoặc có đề xuất đang chờ.");
            if (change.After is { } after)
            {
                var plan = ApplyExecutionSchedule(campaign, after);
                await CheckExecutionVolunteerOverlap(campaign, plan, after, states, ct);
                campaign.OperationsPlan = JsonSerializer.Serialize(plan, SnapshotJson);
            }
            else
            {
                var cancelled = new ActivityExecutionState(change.Before.ActivityId, "CANCELLED", current?.StartedAt, null, change.Reason);
                Audit(campaign, actor, ActivityExecutionAudit, change.Reason, JsonSerializer.Serialize(cancelled, SnapshotJson));
            }
            await QueueExecutionChangeNotice(campaign, change, actor, ct);
        }
        var decided = change with { Status = request.Approve ? "APPROVED" : "REJECTED", DecidedAt = DateTimeOffset.UtcNow, DecidedBy = actor };
        SaveExecutionChange(campaign, actor, ChangeDecided, decided);
        await repository.Save(ct);
        return VisibleChanges(campaign, permission, actor);
    }

    private static void EnsureExecutionStarted(Campaign campaign)
    {
        if (!campaign.StartedAt.HasValue) throw new ApiException(409, "Chương trình chưa bắt đầu.");
    }

    private ExecutionChangesView VisibleChanges(Campaign campaign, OrganizationPermission permission, Guid actor)
    {
        var manager = HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER");
        var overview = permission.Roles.Contains("OWNER") || manager || HasAssignment(campaign, actor, permission, OperationsRole);
        var assigned = ApprovedExecutionDays(campaign).SelectMany(day => day.Activities)
            .Where(activity => CanOperateActivity(activity, actor)).Select(activity => activity.Id).ToHashSet();
        var teamIds = ReadOperationsPlan(campaign).Teams.Where(team => team.LeadUserId == actor).Select(team => team.Id).ToHashSet();
        if (!overview && assigned.Count == 0 && teamIds.Count == 0) throw new ApiException(403, "Bạn không được phân công vận hành chương trình này.");
        return new(Convert.ToBase64String(campaign.Version), manager && !OperationalWritesClosed(campaign) && !IncidentFieldWritesClosed(campaign), ReadExecutionChanges(campaign)
            .Where(item => overview || (item.TeamId is Guid team ? teamIds.Contains(team) : assigned.Contains(item.Before.ActivityId))).ToArray());
    }

    private static ExecutionChange[] ReadExecutionChanges(Campaign campaign) => campaign.Reviews
        .Where(row => row.Action is ChangeProposed or ChangeDecided)
        .OrderByDescending(row => row.Action == ChangeDecided).ThenByDescending(row => row.CreatedAt)
        .Select(row => JsonSerializer.Deserialize<ExecutionChange>(row.SubmittedSnapshot!, SnapshotJson))
        .OfType<ExecutionChange>().DistinctBy(item => item.Id).OrderByDescending(item => item.DecidedAt ?? item.RequestedAt).ToArray();

    private static void SaveExecutionChange(Campaign campaign, Guid actor, string action, ExecutionChange change)
    {
        campaign.UpdatedAt = DateTimeOffset.UtcNow;
        Audit(campaign, actor, action, change.Reason, JsonSerializer.Serialize(change, SnapshotJson));
    }

    private static OperationsPlan ApplyExecutionSchedule(Campaign campaign, ExecutionChangeSlot after)
    {
        var plan = ReadOperationsPlan(campaign);
        var changed = plan with { Days = plan.Days.Select(day => day.Id != after.DayId ? day : day with
        {
            Activities = day.Activities.Select(activity => activity.Id != after.ActivityId ? activity :
                activity with { Start = after.Start, End = after.End, Location = after.Location }).ToArray()
        }).ToArray() };
        var states = ExecutionStates(campaign);
        var active = changed with { Days = changed.Days.Where(IsApprovedExecutionDay).Select(day => day with
        {
            Activities = day.Activities.Where(activity => states.GetValueOrDefault(activity.Id)?.Status != "CANCELLED").ToArray()
        }).ToArray() };
        CheckOverlap(active, changed.Teams.ToDictionary(team => team.Id));
        return changed;
    }

    private async Task QueueExecutionChangeNotice(Campaign campaign, ExecutionChange change, Guid actor, CancellationToken ct)
    {
        var plan = ReadOperationsPlan(campaign);
        var day = plan.Days.Single(item => item.Id == change.Before.DayId);
        var activity = day.Activities.Single(item => item.Id == change.Before.ActivityId);
        var groups = (plan.VolunteerGroups ?? []).Where(group => group.CoversActivity(day.Id, activity.Id))
            .Select(group => group.Id).ToArray();
        var volunteers = await ExecutionRecipients(campaign.Id, groups, false, ct);
        var staff = plan.Teams.Where(team => activity.TeamIds.Contains(team.Id))
            .SelectMany(team => team.StaffUserIds.Concat(team.LeadUserId is Guid lead ? [lead] : []))
            .Concat(new[] { activity.LeadUserId, activity.BackupUserId }.OfType<Guid>());
        var active = (await access.Members(campaign.OrganizationId, ct)).Select(member => member.UserId).ToHashSet();
        foreach (var recipient in volunteers.Concat(staff.Append(change.RequestedBy).Where(active.Contains))
            .Distinct().Where(user => user != actor))
        {
            var eventId = Guid.NewGuid();
            var item = new CampaignAssignmentEvent(eventId, campaign.OrganizationId, campaign.Id, recipient, campaign.Title, [],
                ActivityChanged: new CampaignActivityChangeNotice(activity.Id, activity.Title, change.Kind == "CANCEL"));
            db.AssignmentNotifications.Add(new CampaignNotification { Id = eventId,
                Payload = JsonSerializer.Serialize(item, SnapshotJson), NextAttemptAt = DateTimeOffset.UtcNow });
        }
    }

    private async Task CheckExecutionVolunteerOverlap(Campaign campaign, OperationsPlan plan, ExecutionChangeSlot after,
        Dictionary<Guid, ActivityExecutionState> states, CancellationToken ct)
    {
        var groups = plan.VolunteerGroups ?? [];
        var currentGroups = groups.Where(group => group.CoversActivity(after.DayId, after.ActivityId)).Select(group => group.Id).ToArray();
        if (currentGroups.Length == 0) return;
        var otherGroups = (from day in plan.Days
                           where day.Date == after.Date && IsApprovedExecutionDay(day)
                           from activity in day.Activities
                           where activity.Id != after.ActivityId && states.GetValueOrDefault(activity.Id)?.Status != "CANCELLED" &&
                               activity.Start < after.End && activity.End > after.Start
                           from roster in groups
                           where roster.CoversActivity(day.Id, activity.Id)
                           select roster.Id).Distinct().ToArray();
        if (otherGroups.Length == 0) return;
        var current = ExecutionRecipients(campaign.Id, currentGroups, true, ct);
        var other = ExecutionRecipients(campaign.Id, otherGroups, true, ct);
        await Task.WhenAll(current, other);
        if (current.Result.Intersect(other.Result).Any())
            throw new ApiException(409, "Lịch mới bị trùng với ca của tình nguyện viên đã xác nhận.");
    }

    private async Task<Guid[]> ExecutionRecipients(Guid campaignId, Guid[] groups, bool confirmedOnly, CancellationToken ct)
    {
        if (groups.Length == 0) return [];
        try
        {
            using var response = await clients.CreateClient("launch-volunteer").PostAsJsonAsync(
                $"internal/launch/campaigns/{campaignId}/recipients" + (confirmedOnly ? "?confirmedOnly=true" : ""), groups, ct);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<Guid[]>(ct) ?? [];
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or OperationCanceledException or JsonException)
        {
            throw new ApiException(503, "Chưa xác định được người cần thông báo. Vui lòng thử duyệt lại.");
        }
    }
}
