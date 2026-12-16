using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string TeamExecutionEnabled = "TEAM_EXECUTION_ENABLED";
    private const string TeamExecutionAudit = "TEAM_ACTIVITY_EXECUTION";
    private const string TeamAttendanceAudit = "TEAM_FIRST_DAY_ATTENDANCE";

    private sealed record TeamExecutionLane(Guid Id, string Name, string Description, Guid? Lead, OperationsDay[] Days);
    private sealed record TeamActivityState(Guid TeamId, Guid ActivityId, string Status, DateTimeOffset? StartedAt = null,
        DateTimeOffset? CompletedAt = null, string? Note = null, string? ExceptionReason = null,
        string? PreviousStatus = null, Guid? EvidenceId = null, string? OpenTaskReason = null);
    private sealed record TeamAttendanceSnapshot(Guid TeamId, DateOnly Date, DateTimeOffset RecordedAt, TeamAttendanceMark[] Entries);
    private sealed record ConfirmedAttendanceVolunteer(Guid RegistrationId, Guid GroupId, string FullName);

    public async Task<TeamExecutionView> TeamExecution(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var overview = CanViewTeamOverview(campaign, permission, actor);
        var manager = HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER");
        var canWrite = TeamWritesOpen(campaign);
        var lanes = TeamExecutionLanes(campaign).Select(lane => overview || lane.Lead == actor ? lane :
            lane.Id == Guid.Empty ? lane with { Days = lane.Days.Select(day => day with
            {
                Activities = day.Activities.Where(activity => CanOperateActivity(activity, actor)).ToArray()
            }).Where(day => day.Activities.Length > 0).ToArray() } : lane with { Days = [] })
            .Where(lane => lane.Days.Length > 0).ToArray();
        if (!overview && lanes.Length == 0) throw new ApiException(403, "Bạn chưa được giao điều hành đội nào.");

        var people = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId, member => member.FullName);
        var plan = ReadOperationsPlan(campaign);
        var leadAttendance = lanes.ToDictionary(lane => lane.Id, lane => FirstDayTeamGroups(plan, lane));
        var roster = campaign.StartedAt.HasValue
            ? await ConfirmedTeamRoster(campaign.Id, leadAttendance.Values.SelectMany(ids => ids).Distinct().ToArray(), ct)
            : [];
        var states = ReadTeamExecutionStates(campaign);
        var history = ReadTeamExecutionHistory(campaign);
        var evidence = ReadTeamEvidence(campaign);
        var attendance = ReadTeamAttendance(campaign);
        var global = ExecutionStates(campaign);
        var teams = lanes.Select(lane => new ExecutionTeam(lane.Id, lane.Name, lane.Description,
            canWrite && (lane.Lead == actor || lane.Id == Guid.Empty && lane.Days.SelectMany(day => day.Activities)
                .Any(activity => CanOperateActivity(activity, actor))),
            canWrite && manager,
            TeamAttendanceFor(lane, roster, leadAttendance[lane.Id], attendance.GetValueOrDefault(lane.Id), canWrite && lane.Lead == actor),
            lane.Days.Select(day => new TeamExecutionDay(day.Id, day.Date, day.Title, day.Location, day.Description,
                day.Activities.Select(activity => BuildTeamExecutionActivity(lane, activity, states, history, evidence, global,
                    people.GetValueOrDefault(lane.Lead ?? activity.LeadUserId ?? Guid.Empty),
                    canWrite && OwnsTeamActivity(lane, activity, actor))).ToArray())).ToArray())).ToArray();
        return new(campaign.OrganizationId, campaign.Title, ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh",
            Convert.ToBase64String(campaign.Version), campaign.StartedAt, ExecutionStatus(campaign), teams,
            manager || permission.Roles.Contains("OWNER"), UsesTeamExecution(campaign));
    }

    public async Task<TeamExecutionActivity> UpdateTeamExecution(Guid id, Guid teamId, Guid activityId, TeamActivityCommand request,
        Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var (lane, day, activity) = RequireTeamActivity(campaign, teamId, activityId);
        var decision = request.Action is "APPROVE_EXCEPTION" or "REJECT_EXCEPTION";
        if (!(decision ? HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER") : OwnsTeamActivity(lane, activity, actor)))
            throw new ApiException(403, "Bạn không có quyền cập nhật hoạt động của đội này.");
        EnsureTeamWritable(campaign);
        Match(campaign, request.Version);

        var states = ReadTeamExecutionStates(campaign);
        var history = ReadTeamExecutionHistory(campaign);
        var evidence = ReadTeamEvidence(campaign);
        var global = ExecutionStates(campaign);
        if (global.GetValueOrDefault(activityId)?.Status == "CANCELLED")
            throw new ApiException(409, "Hoạt động đã bị hủy.");
        var current = states.GetValueOrDefault((teamId, activityId)) ?? new TeamActivityState(teamId, activityId, "PENDING");
        var note = request.Note?.Trim();
        var taskReason = request.OpenTaskReason?.Trim();
        var now = DateTimeOffset.UtcNow;
        var next = (request.Action, current.Status) switch
        {
            ("START", "PENDING") => current with { Status = "IN_PROGRESS", StartedAt = now },
            ("COMPLETE", "IN_PROGRESS") => current with
            {
                Status = "COMPLETED", CompletedAt = now, Note = NeedTeamNote(note), OpenTaskReason = taskReason,
                EvidenceId = NeedFreshTeamEvidence(evidence, history, teamId, activityId, request.EvidenceId),
            },
            ("EXCEPTION", "PENDING" or "IN_PROGRESS") => current with
            {
                Status = "EXCEPTION_PENDING", PreviousStatus = current.Status,
                ExceptionReason = NeedTeamNote(note), EvidenceId = NeedFreshTeamEvidence(evidence, history, teamId, activityId, request.EvidenceId),
            },
            ("APPROVE_EXCEPTION", "EXCEPTION_PENDING") => current with { Status = "CANCELLED", CompletedAt = now, Note = note },
            ("REJECT_EXCEPTION", "EXCEPTION_PENDING") => current with
            {
                Status = current.PreviousStatus ?? "PENDING", ExceptionReason = null, PreviousStatus = null,
                Note = null, EvidenceId = null,
            },
            _ => throw new ApiException(409, "Trạng thái hoạt động của đội đã thay đổi. Vui lòng tải lại."),
        };
        if (request.Action == "REJECT_EXCEPTION") _ = NeedTeamNote(note);
        if ((request.Action is "COMPLETE" or "EXCEPTION") && request.EvidenceId is Guid proof &&
            ReadExecutionChanges(campaign).Any(change => change.EvidenceId == proof))
            throw new ApiException(400, "Hãy gửi ảnh minh chứng mới của phần việc này.");
        if (request.Action is "COMPLETE" or "EXCEPTION" &&
            ReadExecutionChanges(campaign).Any(change => change.Before.ActivityId == activityId && change.Status == "PENDING"))
            throw new ApiException(409, "Hãy xử lý đề xuất đổi lịch trước khi hoàn thành phần việc.");
        if (request.Action == "COMPLETE")
        {
            var plan = ReadOperationsPlan(campaign);
            if (day.Id == lane.Days[0].Id)
            {
                var roster = await ConfirmedTeamRoster(id, FirstDayTeamGroups(plan, lane), ct);
                var attendance = ReadTeamAttendance(campaign).GetValueOrDefault(teamId);
                if (roster.Any(row => attendance?.Entries.Any(entry => entry.RegistrationId == row.RegistrationId) != true))
                    throw new ApiException(409, "Hãy ghi điểm danh ngày đầu trước khi hoàn thành hoạt động.");
            }
            var groups = (plan.VolunteerGroups ?? []).Where(group => group.TeamId == teamId && group.CoversActivity(day.Id, activityId))
                .Select(group => group.Id).ToArray();
            if (groups.Length > 0 && string.IsNullOrWhiteSpace(taskReason) &&
                (await TeamOpenTasks(id, activityId, groups, ct)).Length > 0)
                throw new ApiException(409, "Đội còn nhiệm vụ mở. Hãy xử lý hoặc ghi lý do trước khi hoàn thành.");
        }
        campaign.UpdatedAt = now;
        Audit(campaign, actor, TeamExecutionAudit, note ?? "", JsonSerializer.Serialize(next, SnapshotJson));
        if (next.Status is "COMPLETED" or "CANCELLED")
        {
            var totals = TeamExecutionTotals(campaign);
            await QueueOperationalCompletion(campaign, actor, totals.Total, totals.Completed, totals.Cancelled, ct);
        }
        await repository.Save(ct);
        states[(teamId, activityId)] = next;
        return BuildTeamExecutionActivity(lane, activity, states, [next, ..history], evidence, global, null,
            OwnsTeamActivity(lane, activity, actor));
    }

    public async Task<TeamAttendanceView> RecordTeamExecutionAttendance(Guid id, Guid teamId, RecordTeamAttendance request,
        Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var lane = TeamExecutionLanes(campaign).SingleOrDefault(row => row.Id == teamId)
            ?? throw new ApiException(404, "Không tìm thấy đội.");
        if (lane.Lead != actor) throw new ApiException(403, "Chỉ trưởng đội được ghi điểm danh của đội.");
        EnsureTeamWritable(campaign);
        Match(campaign, request.Version);
        var day = lane.Days[0].Date ?? throw new ApiException(409, "Chưa có ngày hoạt động đầu tiên của đội.");
        var groupIds = FirstDayTeamGroups(ReadOperationsPlan(campaign), lane);
        var roster = await ConfirmedTeamRoster(id, groupIds, ct);
        var expected = roster.Select(row => row.RegistrationId).ToHashSet();
        if (request.Entries.Any(row => row is null || row.Status is not ("PRESENT" or "ABSENT")) ||
            request.Entries.Select(row => row.RegistrationId).Distinct().Count() != request.Entries.Length ||
            !expected.SetEquals(request.Entries.Select(row => row.RegistrationId)))
            throw new ApiException(409, "Danh sách xác nhận của đội đã thay đổi. Hãy tải lại và điểm danh đủ từng người.");

        var now = DateTimeOffset.UtcNow;
        var snapshot = new TeamAttendanceSnapshot(teamId, day, now, request.Entries);
        campaign.UpdatedAt = now;
        Audit(campaign, actor, TeamAttendanceAudit, snapshot: JsonSerializer.Serialize(snapshot, SnapshotJson));
        await repository.Save(ct);
        return TeamAttendanceFor(lane, roster, groupIds, snapshot, true);
    }

    private async Task<Campaign> RequireTeamExpenseAccess(Guid id, Guid teamId, Guid activityId, Guid actor, bool write, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var (lane, _, activity) = RequireTeamActivity(campaign, teamId, activityId);
        var owns = OwnsTeamActivity(lane, activity, actor);
        if (!(owns || !write && (CanViewTeamOverview(campaign, permission, actor) ||
            HasAssignment(campaign, actor, permission, FinanceRole))))
            throw new ApiException(403, "Bạn không có quyền xem hoặc ghi chi phí của đội này.");
        if (write)
        {
            EnsureTeamWritable(campaign);
            if (ActivityCancelled(campaign, activityId) ||
                ReadTeamExecutionStates(campaign).GetValueOrDefault((teamId, activityId))?.Status == "CANCELLED")
                throw new ApiException(409, "Hoạt động đã bị hủy.");
        }
        return campaign;
    }

    private static TeamExecutionLane[] TeamExecutionLanes(Campaign campaign)
        => TeamExecutionLanes(ReadOperationsPlan(campaign), ApprovedExecutionDays(campaign));

    private static TeamExecutionLane[] TeamExecutionLanes(OperationsPlan plan, OperationsDay[] days)
    {
        var teams = plan.Teams.Select(team => new TeamExecutionLane(team.Id, team.Name, team.Duties, team.LeadUserId,
            ScopeExecutionDays(days, activity => activity.TeamIds.Contains(team.Id)))).Where(lane => lane.Days.Length > 0);
        var standalone = ScopeExecutionDays(days, activity => activity.TeamIds.Length == 0);
        return standalone.Length == 0 ? teams.ToArray() :
            [..teams, new TeamExecutionLane(Guid.Empty, "Hoạt động độc lập", "", null, standalone)];
    }

    private static OperationsDay[] ScopeExecutionDays(OperationsDay[] days, Func<OperationsActivity, bool> predicate) =>
        days.Select(day => day with { Activities = day.Activities.Where(predicate).OrderBy(activity => activity.Start)
                .ThenBy(activity => activity.Id).ToArray() }).Where(day => day.Activities.Length > 0).ToArray();

    private static (TeamExecutionLane Lane, OperationsDay Day, OperationsActivity Activity) RequireTeamActivity(
        Campaign campaign, Guid teamId, Guid activityId)
    {
        var lane = TeamExecutionLanes(campaign).SingleOrDefault(row => row.Id == teamId)
            ?? throw new ApiException(404, "Không tìm thấy đội.");
        var day = lane.Days.SingleOrDefault(row => row.Activities.Any(activity => activity.Id == activityId))
            ?? throw new ApiException(404, "Hoạt động không thuộc đội này.");
        return (lane, day, day.Activities.Single(activity => activity.Id == activityId));
    }

    private static bool CanViewTeamOverview(Campaign campaign, OrganizationPermission permission, Guid actor) =>
        permission.Roles.Contains("OWNER") || HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER") ||
        HasAssignment(campaign, actor, permission, OperationsRole);

    private static bool OwnsTeamActivity(TeamExecutionLane lane, OperationsActivity activity, Guid actor) =>
        lane.Id == Guid.Empty ? CanOperateActivity(activity, actor) : lane.Lead == actor;

    private static bool TeamWritesOpen(Campaign campaign) => campaign.StartedAt.HasValue &&
        UsesTeamExecution(campaign) && !IncidentFieldWritesClosed(campaign) && ExecutionStatus(campaign) == "IN_PROGRESS";

    private static void EnsureTeamWritable(Campaign campaign)
    {
        EnsureExecutionStarted(campaign);
        EnsureIncidentFieldWritesOpen(campaign);
        if (!TeamWritesOpen(campaign)) throw new ApiException(409, "Đã chuyển sang tổng kết. Không thể sửa hoạt động của đội.");
    }

    private static string NeedTeamNote(string? note) =>
        !string.IsNullOrWhiteSpace(note) ? note : throw new ApiException(400, "Hãy nhập kết quả hoặc lý do.");

    private static bool UsesTeamExecution(Campaign campaign) => campaign.Reviews.Any(row =>
        row.Action is TeamExecutionEnabled or TeamExecutionAudit or TeamAttendanceAudit or TeamEvidenceAudit);

    private static void EnableTeamExecution(Campaign campaign, Guid actor)
    {
        if (TeamExecutionLanes(campaign).Any(lane => lane.Id != Guid.Empty))
            Audit(campaign, actor, TeamExecutionEnabled);
    }

    private static (int Total, int Completed, int Cancelled) TeamExecutionTotals(Campaign campaign)
    {
        var states = ReadTeamExecutionStates(campaign);
        var legacy = ExecutionStates(campaign);
        var rows = TeamExecutionLanes(campaign).SelectMany(lane => lane.Days.SelectMany(day => day.Activities)
            .Select(activity => legacy.GetValueOrDefault(activity.Id)?.Status == "CANCELLED"
                ? "CANCELLED" : states.GetValueOrDefault((lane.Id, activity.Id))?.Status)).ToArray();
        return (rows.Length, rows.Count(state => state == "COMPLETED"), rows.Count(state => state == "CANCELLED"));
    }

    private static TeamActivityState[] ReadTeamExecutionHistory(Campaign campaign) =>
        TeamRows<TeamActivityState>(campaign, TeamExecutionAudit).ToArray();

    private static Dictionary<(Guid, Guid), TeamActivityState> ReadTeamExecutionStates(Campaign campaign) =>
        TeamRows<TeamActivityState>(campaign, TeamExecutionAudit).DistinctBy(row => (row.TeamId, row.ActivityId))
            .ToDictionary(row => (row.TeamId, row.ActivityId));

    private static Dictionary<Guid, TeamAttendanceSnapshot> ReadTeamAttendance(Campaign campaign) =>
        TeamRows<TeamAttendanceSnapshot>(campaign, TeamAttendanceAudit).DistinctBy(row => row.TeamId).ToDictionary(row => row.TeamId);

    private static IEnumerable<T> TeamRows<T>(Campaign campaign, string action) where T : class => campaign.Reviews
        .Where(row => row.Action == action && row.SubmittedSnapshot is not null)
        .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
        .Select(row => JsonSerializer.Deserialize<T>(row.SubmittedSnapshot!, SnapshotJson)).OfType<T>();

    private static Guid[] FirstDayTeamGroups(OperationsPlan plan, TeamExecutionLane lane)
    {
        if (lane.Id == Guid.Empty) return [];
        var first = lane.Days[0];
        return (plan.VolunteerGroups ?? []).Where(group => group.TeamId == lane.Id &&
            first.Activities.Any(activity => group.CoversActivity(first.Id, activity.Id))).Select(group => group.Id).ToArray();
    }

    private async Task<ConfirmedAttendanceVolunteer[]> ConfirmedTeamRoster(Guid campaignId, Guid[] groups, CancellationToken ct) =>
        groups.Length == 0 ? [] : (await CloseoutRequest<ConfirmedAttendanceVolunteer[]>("launch-volunteer",
            $"internal/launch/campaigns/{campaignId}/confirmed-attendance-roster", groups, ct))!;

    private async Task<OpenActivityTask[]> TeamOpenTasks(Guid campaignId, Guid activityId, Guid[] groups, CancellationToken ct) =>
        (await CloseoutRequest<OpenActivityTask[]>("launch-volunteer",
            $"internal/launch/campaigns/{campaignId}/activities/{activityId}/team-open-tasks", groups, ct))!;

    private static TeamAttendanceView TeamAttendanceFor(TeamExecutionLane lane, ConfirmedAttendanceVolunteer[] roster, Guid[] groups,
        TeamAttendanceSnapshot? attendance, bool canRecord)
    {
        var statuses = attendance?.Entries.ToDictionary(row => row.RegistrationId, row => row.Status) ?? [];
        var entries = roster.Where(row => groups.Contains(row.GroupId)).DistinctBy(row => row.RegistrationId)
            .OrderBy(row => row.FullName).ThenBy(row => row.RegistrationId)
            .Select(row => new TeamAttendanceEntry(row.RegistrationId, row.FullName, statuses.GetValueOrDefault(row.RegistrationId))).ToArray();
        return new(lane.Days[0].Date, attendance?.RecordedAt, canRecord && entries.Length > 0, entries);
    }

    private static TeamExecutionActivity BuildTeamExecutionActivity(TeamExecutionLane lane, OperationsActivity activity,
        Dictionary<(Guid, Guid), TeamActivityState> states, TeamActivityState[] history, TeamEvidenceRow[] evidence,
        Dictionary<Guid, ActivityExecutionState> global, string? leadName, bool canOperate)
    {
        var row = states.GetValueOrDefault((lane.Id, activity.Id));
        var cancelled = global.GetValueOrDefault(activity.Id);
        var isCancelled = cancelled?.Status == "CANCELLED";
        return new(activity.Id, activity.Title, activity.Tasks, activity.Start, activity.End, activity.Location, leadName,
            isCancelled ? "CANCELLED" : row?.Status ?? "PENDING", row?.StartedAt, row?.CompletedAt, row?.Note,
            isCancelled ? cancelled!.Note : row?.ExceptionReason,
            evidence.Where(report => report.TeamId == lane.Id && report.ActivityId == activity.Id).Select(report => report.Evidence).ToArray(),
            history.Where(state => state.TeamId == lane.Id && state.ActivityId == activity.Id).Select(state => state.EvidenceId)
                .OfType<Guid>().Distinct().ToArray(), canOperate && !isCancelled);
    }
}
