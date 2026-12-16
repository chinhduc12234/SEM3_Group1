using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string CloseoutBegan = "CLOSEOUT_BEGAN";
    private const string CloseoutSubmitted = "CLOSEOUT_SUBMITTED";
    private const string CloseoutReturned = "CLOSEOUT_RETURNED";
    private const string CloseoutApproved = "CLOSEOUT_APPROVED";

    public async Task<CampaignCloseoutView> Closeout(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        if (!permission.Roles.Contains("OWNER") && !HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER") &&
            !HasAssignment(campaign, actor, permission, FinanceRole))
            throw new ApiException(403, "Bạn không có quyền xem tổng kết chương trình.");
        EnsureExecutionStarted(campaign);
        return await CloseoutView(campaign, permission, actor, ct);
    }

    public async Task<CampaignCloseoutView> BeginCloseout(Guid id, VersionRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        RequireCloseoutManager(campaign, permission, actor);
        EnsureExecutionStarted(campaign);
        Match(campaign, request.Version);
        EnsureIncidentFieldWritesOpen(campaign);
        if (ExecutionStatus(campaign) != "IN_PROGRESS") throw new ApiException(409, "Trạng thái tổng kết đã thay đổi.");
        if (HasUnfinishedActivities(campaign)) throw new ApiException(409, "Hãy hoàn thành hoặc hủy các hoạt động còn mở.");
        var snapshot = await CloseoutDonations(id, ct);
        WriteCloseout(campaign, actor, CloseoutBegan);
        await repository.Save(ct);
        return BuildCloseoutView(campaign, permission, actor, snapshot);
    }

    public async Task<CampaignCloseoutView> SubmitCloseout(Guid id, SubmitCloseoutRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        RequireCloseoutManager(campaign, permission, actor);
        Match(campaign, request.Version);
        if (ExecutionStatus(campaign) != "SUMMARIZING") throw new ApiException(409, "Trạng thái tổng kết đã thay đổi.");
        var publicNote = request.PublicNote.Trim();
        if (publicNote.Length < 5) throw new ApiException(400, "Nhập kết quả công khai ít nhất 5 ký tự.");
        var inventoryNote = request.InventoryNote?.Trim();

        var root = $"internal/launch/campaigns/{id}";
        var roster = (await CloseoutRequest<LaunchRoster>("launch-volunteer", root + "/roster", null, ct))!;
        var rosterHold = new HoldLaunchRoster(roster.Revision, Guid.NewGuid());
        var donationHold = new DonationCloseoutHoldRequest(Guid.NewGuid());
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(14));
        try
        {
            await CloseoutRequest<object>("launch-volunteer", root + "/roster/hold", rosterHold, limit.Token);
            var donations = (await CloseoutRequest<DonationCloseoutSnapshot>("launch-donation", root + "/closeout/hold", donationHold, limit.Token))!;
            var blockers = CloseoutBlockers(campaign, donations);
            if (blockers.Length > 0) throw new ApiException(409, blockers[0]);
            if (donations.Items.Any(item => item.RemainingQuantity > 0) && string.IsNullOrWhiteSpace(inventoryNote))
                throw new ApiException(400, "Ghi phương án xử lý hiện vật còn lại.");
            var submission = new CloseoutSubmission(Guid.NewGuid(), actor, DateTimeOffset.UtcNow, publicNote,
                inventoryNote, CloseoutNumbers(campaign, donations));
            WriteCloseout(campaign, actor, CloseoutSubmitted, snapshot: JsonSerializer.Serialize(submission, SnapshotJson));
            await repository.Save(limit.Token);
            return BuildCloseoutView(campaign, permission, actor, donations);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new ApiException(503, "Quá thời gian chốt số liệu. Vui lòng thử lại.");
        }
        finally
        {
            await Task.WhenAll(ReleaseCloseoutHold("launch-volunteer", root + "/roster/release", rosterHold),
                ReleaseCloseoutHold("launch-donation", root + "/closeout/release", donationHold));
        }
    }

    public async Task<CampaignCloseoutView> DecideCloseout(Guid id, DecideCloseoutRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, ["OWNER"], ct);
        Match(campaign, request.Version);
        var submission = LastCloseoutSubmission(campaign);
        if (ExecutionStatus(campaign) != "PENDING_REVIEW" || submission?.Id != request.SubmissionId)
            throw new ApiException(409, "Bản tổng kết đang chờ duyệt đã thay đổi.");
        if (submission.SubmittedBy == actor) throw new ApiException(403, "Người gửi không thể tự duyệt bản tổng kết.");
        var note = request.Note?.Trim() ?? "";
        if (!request.Approve && note.Length < 5) throw new ApiException(400, "Ghi lý do trả lại ít nhất 5 ký tự.");
        WriteCloseout(campaign, actor, request.Approve ? CloseoutApproved : CloseoutReturned, note);
        await repository.Save(ct);
        return BuildCloseoutView(campaign, permission, actor, submission.Facts.Donations);
    }

    private async Task<CampaignCloseoutView> CloseoutView(Campaign campaign, OrganizationPermission permission, Guid actor, CancellationToken ct)
    {
        var submission = LastCloseoutSubmission(campaign);
        var donations = OperationalWritesClosed(campaign) && submission is not null
            ? submission.Facts.Donations : await CloseoutDonations(campaign.Id, ct);
        return BuildCloseoutView(campaign, permission, actor, donations);
    }

    private CampaignCloseoutView BuildCloseoutView(Campaign campaign, OrganizationPermission permission, Guid actor,
        DonationCloseoutSnapshot donations)
    {
        var status = ExecutionStatus(campaign);
        var submission = LastCloseoutSubmission(campaign);
        return new(campaign.OrganizationId, campaign.Title, Convert.ToBase64String(campaign.Version), status,
            HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER"),
            permission.Roles.Contains("OWNER") && status == "PENDING_REVIEW" && submission?.SubmittedBy != actor,
            OperationalWritesClosed(campaign) ? [] : CloseoutBlockers(campaign, donations),
            OperationalWritesClosed(campaign) && submission is not null ? submission.Facts : CloseoutNumbers(campaign, donations),
            submission, CloseoutHistoryRows(campaign).Select(row => new CloseoutHistory(row.Action, row.CreatedAt, row.Note)).ToArray());
    }

    private static string[] CloseoutBlockers(Campaign campaign, DonationCloseoutSnapshot donations)
    {
        var blockers = new List<string>();
        if (HasUnfinishedActivities(campaign)) blockers.Add("Hãy hoàn thành hoặc hủy các hoạt động còn mở.");
        if (ReadExecutionChanges(campaign).Any(change => change.Status == "PENDING")) blockers.Add("Còn đề xuất thay đổi đang chờ xử lý.");
        if (ReadTeamExpenses(campaign).Any(item => item.Status == "PENDING")) blockers.Add("Còn khai báo chi phí của đội đang chờ kiểm tra.");
        if (ReadBudgetPlan(campaign)?.Expenses.Any(expense => expense.ActualAmount is null) == true)
            blockers.Add("Hãy ghi chi thực tế cho mọi khoản trong dự toán, kể cả khoản không chi.");
        if (donations.PendingMoneyCount > 0) blockers.Add("Còn giao dịch ủng hộ đang chờ xử lý.");
        if (donations.OpenAppointmentCount > 0) blockers.Add("Còn lịch giao hoặc đề nghị hiện vật chưa xử lý.");
        return blockers.ToArray();
    }

    private static bool HasUnfinishedActivities(Campaign campaign)
    {
        if (UsesTeamExecution(campaign))
        {
            var totals = TeamExecutionTotals(campaign);
            return totals.Completed + totals.Cancelled != totals.Total;
        }
        var states = ExecutionStates(campaign);
        return ApprovedExecutionDays(campaign).SelectMany(day => day.Activities)
            .Any(activity => states.GetValueOrDefault(activity.Id)?.Status is not ("COMPLETED" or "CANCELLED"));
    }

    private CloseoutFacts CloseoutNumbers(Campaign campaign, DonationCloseoutSnapshot donations)
    {
        var activities = ApprovedExecutionDays(campaign).SelectMany(day => day.Activities).ToArray();
        var states = ExecutionStates(campaign);
        var planned = ReadBudgetPlan(campaign);
        var unplanned = ReadUnplannedExpenses(campaign).Sum(row => row.Amount);
        var completion = EffectiveActivityOutcomes(campaign, states);
        var volunteers = UsesTeamExecution(campaign) ? ReadTeamAttendance(campaign).Values.SelectMany(entry => entry.Entries.Where(row => row.Status == "PRESENT")
            .Select(row => (entry.Date, row.RegistrationId))).Distinct().Count() : activities.Sum(row => row.Attendance?.VolunteersPresent ?? 0);
        return new(completion.Completed, completion.Cancelled,
            activities.Sum(row => row.Attendance?.StaffPresent ?? 0), volunteers,
            ReadActivityPhotoReports(campaign).Count() + ReadTeamEvidence(campaign).Length,
            planned is null ? 0 : Totals(planned).Estimated, (planned?.Expenses.Sum(row => row.ActualAmount ?? 0) ?? 0) + unplanned,
            unplanned, donations);
    }

    private static (int Completed, int Cancelled) EffectiveActivityOutcomes(Campaign campaign, Dictionary<Guid, ActivityExecutionState> legacy)
    {
        if (!UsesTeamExecution(campaign)) return (legacy.Values.Count(row => row.Status == "COMPLETED"), legacy.Values.Count(row => row.Status == "CANCELLED"));
        var teamStates = ReadTeamExecutionStates(campaign);
        var outcomes = TeamExecutionLanes(campaign).SelectMany(lane => lane.Days.SelectMany(day => day.Activities)
                .Select(activity => (activity.Id, Status: legacy.GetValueOrDefault(activity.Id)?.Status == "CANCELLED" ? "CANCELLED"
                    : teamStates.GetValueOrDefault((lane.Id, activity.Id))?.Status)))
            .GroupBy(row => row.Id).Select(group =>
                group.All(row => row.Status == "CANCELLED") ? "CANCELLED" :
                    group.All(row => row.Status is "COMPLETED" or "CANCELLED") ? "COMPLETED" : "OPEN").ToArray();
        return (outcomes.Count(row => row == "COMPLETED"), outcomes.Count(row => row == "CANCELLED"));
    }

    private static IEnumerable<CampaignReview> CloseoutHistoryRows(Campaign campaign) =>
        campaign.Reviews.Where(row => IsCloseoutAction(row.Action)).OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id);

    private static bool IsCloseoutAction(string action) => action is CloseoutBegan or CloseoutSubmitted or CloseoutReturned or CloseoutApproved;

    private static string ExecutionStatus(Campaign campaign) => !campaign.StartedAt.HasValue ? "NOT_STARTED" :
        CloseoutHistoryRows(campaign).FirstOrDefault()?.Action switch
        {
            CloseoutBegan or CloseoutReturned => "SUMMARIZING",
            CloseoutSubmitted => "PENDING_REVIEW",
            CloseoutApproved => "CLOSED",
            _ => "IN_PROGRESS",
        };

    private static bool OperationalWritesClosed(Campaign campaign) => ExecutionStatus(campaign) is "PENDING_REVIEW" or "CLOSED";

    private static void EnsureOperationalWritesOpen(Campaign campaign)
    {
        if (OperationalWritesClosed(campaign))
            throw new ApiException(409, "Dữ liệu vận hành đang được chốt. Chương trình chỉ cho phép xem.");
    }

    private static CloseoutSubmission? LastCloseoutSubmission(Campaign campaign) =>
        CloseoutHistoryRows(campaign).FirstOrDefault(row => row.Action == CloseoutSubmitted)?.SubmittedSnapshot is { } payload
            ? JsonSerializer.Deserialize<CloseoutSubmission>(payload, SnapshotJson) : null;

    private static PublicExecutionOutcome? PublicOutcome(Campaign campaign)
    {
        if (ExecutionStatus(campaign) != "CLOSED" || LastCloseoutSubmission(campaign) is not { } submission) return null;
        return new(submission.PublicNote, submission.Facts.CompletedActivities, submission.Facts.CancelledActivities,
            submission.Facts.VolunteerAttendances, submission.Facts.ActualExpenses, CloseoutHistoryRows(campaign).First().CreatedAt);
    }

    private static void WriteCloseout(Campaign campaign, Guid actor, string action, string note = "", string? snapshot = null)
    {
        campaign.UpdatedAt = DateTimeOffset.UtcNow;
        Audit(campaign, actor, action, note, snapshot);
    }

    private static void RequireCloseoutManager(Campaign campaign, OrganizationPermission permission, Guid actor)
    {
        if (!HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER"))
            throw new ApiException(403, "Chỉ quản lý chiến dịch được phân công có thể gửi tổng kết.");
    }

    private async Task<DonationCloseoutSnapshot> CloseoutDonations(Guid id, CancellationToken ct) =>
        (await CloseoutRequest<DonationCloseoutSnapshot>("launch-donation", $"internal/launch/campaigns/{id}/closeout", null, ct))!;

    private async Task<T?> CloseoutRequest<T>(string client, string path, object? body, CancellationToken ct)
    {
        try
        {
            var http = clients.CreateClient(client);
            using var response = body is null ? await http.GetAsync(path, ct) : await http.PostAsJsonAsync(path, body, ct);
            if (response.StatusCode == HttpStatusCode.Conflict)
                throw new ApiException(409, "Số liệu vừa thay đổi. Vui lòng tải lại trước khi gửi tổng kết.");
            response.EnsureSuccessStatusCode();
            return response.StatusCode == HttpStatusCode.NoContent ? default :
                await response.Content.ReadFromJsonAsync<T>(ct) ?? throw new JsonException("Closeout snapshot is missing.");
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or OperationCanceledException or JsonException)
        {
            throw new ApiException(503, "Chưa đối chiếu được dữ liệu chương trình. Vui lòng thử lại.");
        }
    }

    private async Task ReleaseCloseoutHold(string client, string path, object body)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        try { await CloseoutRequest<object>(client, path, body, timeout.Token); }
        catch (Exception ex) when (ex is ApiException or OperationCanceledException) { /* Lease expires automatically. */ }
    }
}
