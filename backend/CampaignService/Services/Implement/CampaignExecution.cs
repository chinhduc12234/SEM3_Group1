using System.Text.Json;
using System.Net.Http.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string ActivityExecutionAudit = "ACTIVITY_EXECUTION";

    public async Task<CampaignExecutionView> Execution(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var days = ApprovedExecutionDays(campaign);
        var manager = HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER");
        var writesOpen = !OperationalWritesClosed(campaign) && !IncidentFieldWritesClosed(campaign);
        var legacyWrites = writesOpen && !UsesTeamExecution(campaign);
        var overview = permission.Roles.Contains("OWNER") || manager ||
            HasAssignment(campaign, actor, permission, "VOLUNTEER_COORDINATOR");
        if (!overview && !days.SelectMany(day => day.Activities).Any(activity => CanOperateActivity(activity, actor)))
            throw new ApiException(403, "Bạn không được phân công vận hành chương trình này.");

        var people = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId, member => member.FullName);
        var states = ExecutionStates(campaign);
        var result = days.Select(day => new ExecutionDay(day.Id, day.Date, day.Title,
            day.Activities.Where(activity => overview || CanOperateActivity(activity, actor))
                .OrderBy(activity => activity.Start).ThenBy(activity => activity.Id).Select(activity =>
                {
                    var state = states.GetValueOrDefault(activity.Id);
                    var lead = activity.LeadUserId is Guid user ? people.GetValueOrDefault(user) : null;
                    return new ActivityExecutionView(activity.Id, activity.Title, activity.Start, activity.End, activity.Location,
                        lead, state?.Status ?? "PENDING", state?.StartedAt, state?.CompletedAt, state?.Note,
                        legacyWrites && CanOperateActivity(activity, actor));
                }).ToArray()))
            .Where(day => overview || day.Activities.Length > 0).ToArray();
        return new(campaign.OrganizationId, campaign.Title, ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh", Convert.ToBase64String(campaign.Version),
            campaign.StartedAt, manager && legacyWrites, result,
            writesOpen && HasAssignment(campaign, actor, permission, OperationsRole),
            ExecutionStatus(campaign), manager || permission.Roles.Contains("OWNER"));
    }

    public async Task<ActivityExecutionState> UpdateExecution(Guid id, Guid activityId, ActivityExecutionRequest request,
        Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var activity = ApprovedExecutionDays(campaign).SelectMany(day => day.Activities)
            .SingleOrDefault(item => item.Id == activityId) ?? throw new ApiException(404, "Không tìm thấy hoạt động.");
        var allowed = request.Action == "REOPEN"
            ? HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER")
            : CanOperateActivity(activity, actor);
        if (!allowed) throw new ApiException(403, "Bạn không có quyền cập nhật tiến độ hoạt động này.");
        if (!campaign.StartedAt.HasValue) throw new ApiException(409, "Chương trình chưa bắt đầu.");
        EnsureOperationalWritesOpen(campaign);
        EnsureIncidentFieldWritesOpen(campaign);
        if (UsesTeamExecution(campaign)) throw new ApiException(409, "Hãy cập nhật tiến độ trong công việc theo đội.");
        Match(campaign, request.Version);

        var current = ExecutionStates(campaign).GetValueOrDefault(activityId)
            ?? new ActivityExecutionState(activityId, "PENDING", null, null, null);
        var note = request.Note?.Trim();
        var taskReason = request.OpenTaskReason?.Trim();
        var now = DateTimeOffset.UtcNow;
        var next = (request.Action, current.Status) switch
        {
            ("START", "PENDING") => current with { Status = "IN_PROGRESS", StartedAt = now },
            ("COMPLETE", "IN_PROGRESS") when !string.IsNullOrEmpty(note) =>
                current with { Status = "COMPLETED", CompletedAt = now, Note = note, OpenTaskReason = taskReason },
            ("REOPEN", "COMPLETED") when !string.IsNullOrEmpty(note) =>
                current with { Status = "IN_PROGRESS", CompletedAt = null, Note = null, OpenTaskReason = null },
            ("COMPLETE", "IN_PROGRESS") or ("REOPEN", "COMPLETED") =>
                throw new ApiException(400, "Nhập kết quả hoặc lý do trước khi lưu."),
            _ => throw new ApiException(409, "Trạng thái hoạt động đã thay đổi. Vui lòng tải lại.")
        };
        if (next.Status == "COMPLETED" && (await OpenTasks(id, activityId, ct)).Length > 0 && string.IsNullOrEmpty(taskReason))
            throw new ApiException(409, "Vẫn còn nhiệm vụ mở. Hãy xử lý hoặc ghi lý do trước khi hoàn thành.");
        campaign.UpdatedAt = now;
        Audit(campaign, actor, ActivityExecutionAudit, note ?? "", JsonSerializer.Serialize(next, SnapshotJson));
        await repository.Save(ct);
        return next;
    }

    public async Task<ActivityFieldWorkView> ExecutionFieldWork(Guid id, Guid activityId, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var days = ApprovedExecutionDays(campaign);
        var activity = days.SelectMany(day => day.Activities).SingleOrDefault(item => item.Id == activityId)
            ?? throw new ApiException(404, "Không tìm thấy hoạt động.");
        var operations = HasAssignment(campaign, actor, permission, "VOLUNTEER_COORDINATOR");
        if (!operations && !permission.Roles.Contains("OWNER") &&
            !HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER") && !CanOperateActivity(activity, actor))
            throw new ApiException(403, "Bạn không được phân công vận hành chương trình này.");
        var plan = ReadOperationsPlan(campaign);
        var managesTasks = plan.Teams.Any(team => activity.TeamIds.Contains(team.Id) && team.LeadUserId == actor);
        var started = campaign.StartedAt.HasValue && !ActivityCancelled(campaign, activityId) &&
            !OperationalWritesClosed(campaign) && !IncidentFieldWritesClosed(campaign);
        return new(Convert.ToBase64String(campaign.Version), activity, activity.Attendance, started && operations,
            started && (operations || CanOperateActivity(activity, actor)), managesTasks,
            await OpenTasks(id, activityId, ct),
            ReadActivityPhotoReports(campaign).Where(report => report.ActivityId == activityId).OrderByDescending(report => report.SentAt).ToArray(),
            campaign.StartedAt.HasValue && ReadBudgetPlan(campaign)?.Receiving?.Goods is not null &&
            (permission.Roles.Contains("OWNER") || CanOperateActivity(activity, actor) ||
                HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER")));
    }

    private async Task<OpenActivityTask[]> OpenTasks(Guid campaignId, Guid activityId, CancellationToken ct)
    {
        try
        {
            using var response = await clients.CreateClient("launch-volunteer")
                .GetAsync($"internal/launch/campaigns/{campaignId}/activities/{activityId}/open-tasks", ct);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<OpenActivityTask[]>(ct)
                ?? throw new JsonException("Missing open tasks.");
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or JsonException or OperationCanceledException)
        {
            throw new ApiException(503, "Chưa kiểm tra được nhiệm vụ tình nguyện. Vui lòng thử lại.");
        }
    }

    private static OperationsDay[] ApprovedExecutionDays(Campaign campaign)
    {
        if (!IsModernPublication(campaign)) throw new ApiException(409, "Chương trình chưa có kế hoạch đã công bố.");
        return ReadOperationsPlan(campaign).Days
            .Where(IsApprovedExecutionDay)
            .OrderBy(day => day.Date).ThenBy(day => day.Id).ToArray();
    }

    private static bool IsApprovedExecutionDay(OperationsDay day) => day.ExtraReason is null || day.ExtraApprovedAt.HasValue;

    private static bool ActivityCancelled(Campaign campaign, Guid activityId) =>
        ExecutionStates(campaign).GetValueOrDefault(activityId)?.Status == "CANCELLED";

    public async Task<(bool Cancelled, bool WritesClosed)> ExecutionActivityPolicy(Guid id, Guid activityId, Guid? teamId, CancellationToken ct)
    {
        var snapshots = await repository.Query.Where(campaign => campaign.Id == id && campaign.StartedAt != null)
            .SelectMany(campaign => campaign.Reviews.Where(review => review.Action == ActivityExecutionAudit ||
                teamId.HasValue && review.Action == TeamExecutionAudit ||
                review.Action == CloseoutBegan || review.Action == CloseoutSubmitted || review.Action == CloseoutApproved || review.Action == CloseoutReturned))
            .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
            .Select(row => new { row.Action, row.SubmittedSnapshot }).ToArrayAsync(ct);
        var cancelled = snapshots.Any(row => row.SubmittedSnapshot is { } snapshot &&
            (row.Action == ActivityExecutionAudit &&
                JsonSerializer.Deserialize<ActivityExecutionState>(snapshot, SnapshotJson) is { Status: "CANCELLED" } state && state.Id == activityId ||
             row.Action == TeamExecutionAudit &&
                JsonSerializer.Deserialize<TeamActivityState>(snapshot, SnapshotJson) is { Status: "CANCELLED" } teamState &&
                teamState.TeamId == teamId && teamState.ActivityId == activityId));
        var closeout = snapshots.FirstOrDefault(row => IsCloseoutAction(row.Action));
        var held = await repository.Query.AnyAsync(row => row.Id == id && row.LifecycleStatus != null, ct);
        return (cancelled, held || closeout?.Action is CloseoutSubmitted or CloseoutApproved);
    }

    private static bool CanOperateActivity(OperationsActivity activity, Guid actor) =>
        activity.LeadUserId == actor || activity.BackupUserId == actor;

    private static Dictionary<Guid, ActivityExecutionState> ExecutionStates(Campaign campaign) => campaign.Reviews
        .Where(review => review.Action == ActivityExecutionAudit && review.SubmittedSnapshot is not null)
        .OrderByDescending(review => review.CreatedAt).ThenByDescending(review => review.Id)
        .Select(review => JsonSerializer.Deserialize<ActivityExecutionState>(review.SubmittedSnapshot!, SnapshotJson))
        .OfType<ActivityExecutionState>().DistinctBy(state => state.Id).ToDictionary(state => state.Id);
}
