using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string LifecycleChanged = "CAMPAIGN_LIFECYCLE";

    private static bool ParticipationOnHold(Campaign campaign) => campaign.LifecycleStatus is not null;

    private static IEnumerable<CampaignLifecycleView?> LifecycleChanges(Campaign campaign) =>
        campaign.Reviews.Where(row => row.Action == LifecycleChanged)
            .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
            .Select(row => JsonSerializer.Deserialize<CampaignLifecycleView>(row.SubmittedSnapshot!, SnapshotJson));

    private static CampaignLifecycleView? Lifecycle(Campaign campaign) => LifecycleChanges(campaign).FirstOrDefault();

    public async Task<CampaignLifecycleControls> LifecycleControls(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        return new(Convert.ToBase64String(campaign.Version),
            permission.Roles.Contains("OWNER") && campaign.Status == "PUBLISHED" && campaign.StartedAt is null && campaign.LifecycleStatus != "CANCELLED",
            campaign.StartDate, Lifecycle(campaign));
    }

    public async Task<CampaignView> ChangeLifecycle(Guid id, CampaignLifecycleRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await access.Require(campaign.OrganizationId, actor, ["OWNER"], ct);
        Match(campaign, request.Version);
        if (campaign.Status != "PUBLISHED" || campaign.StartedAt is not null || campaign.LifecycleStatus == "CANCELLED")
            throw new ApiException(409, "Chỉ đổi trạng thái chiến dịch đã công bố, chưa bắt đầu và chưa hủy.");

        var status = request.Action switch
        {
            "POSTPONE" => "POSTPONED",
            "CANCEL" when request.ProposedStartDate is null => "CANCELLED",
            "RESUME" when campaign.LifecycleStatus == "POSTPONED" => "ACTIVE",
            _ => throw new ApiException(409, "Thao tác không phù hợp với trạng thái hiện tại.")
        };
        var reason = request.Reason.Trim();
        if (reason.Length < 5) throw new ApiException(400, "Nhập lý do từ 5 ký tự trở lên.");
        var now = DateTimeOffset.UtcNow;
        var timezone = TimeZoneInfo.FindSystemTimeZoneById(ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh");
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, timezone).DateTime);
        var nextDate = request.ProposedStartDate ?? (status == "ACTIVE" ? campaign.StartDate : null);
        if (nextDate < today || status == "ACTIVE" && nextDate is null)
            throw new ApiException(400, "Chọn ngày bắt đầu từ hôm nay trở đi.");
        var current = Lifecycle(campaign);
        if (status == "POSTPONED" && current is { Status: "POSTPONED" } &&
            current.Reason == reason && current.ProposedStartDate == nextDate)
            return View(campaign);
        if (status == "ACTIVE" && PendingScheduleChange(campaign) is not null)
            throw new ApiException(409, "Xử lý đề xuất đổi địa điểm đang chờ trước khi mở lại.");
        if (status == "ACTIVE" && nextDate == campaign.StartDate &&
            ReadOperationsPlan(campaign).Days.Any(day => IsApprovedExecutionDay(day) && day.Date < today))
            throw new ApiException(409, "Lịch cũ đã qua. Chọn một ngày mới để mở lại.");

        var members = await access.Members(campaign.OrganizationId, ct);
        var rosterPath = $"internal/launch/campaigns/{id}/roster";
        var fundsPath = $"internal/launch/campaigns/{id}/closeout";
        var recipientsPath = $"internal/launch/campaigns/{id}/lifecycle-recipients";
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(22));
        var token = deadline.Token;
        HoldLaunchRoster? rosterHold = null;
        DonationCloseoutHoldRequest? fundsHold = null;
        try
        {
            var roster = await LifecyclePeer<LaunchRoster>("launch-volunteer", rosterPath, null, token)
                ?? throw new ApiException(503, "Chưa đọc được bản chốt đội hình.");
            rosterHold = new(roster.Revision, Guid.NewGuid());
            await LifecyclePeer<object>("launch-volunteer", rosterPath + "/hold", rosterHold, token);
            fundsHold = new(Guid.NewGuid());
            await LifecyclePeer<object>("launch-donation", fundsPath + "/lifecycle-hold", fundsHold, token);

            var volunteers = LifecyclePeer<Guid[]>("launch-volunteer", recipientsPath, null, token);
            var donors = LifecyclePeer<Guid[]>("launch-donation", recipientsPath, null, token);
            await Task.WhenAll(volunteers, donors);
            var registered = await volunteers ?? [];
            var contributors = await donors ?? [];
            var shiftSchedule = status == "ACTIVE" && nextDate != campaign.StartDate;
            if (shiftSchedule)
            {
                if (!request.ParticipantsNotified && (registered.Length > 0 || contributors.Length > 0))
                    throw new ApiException(409, "Xác nhận đã trao đổi lịch mới với người tham gia và người ủng hộ trước khi mở lại.");
                ShiftPublishedDates(campaign, nextDate!.Value, today, actor);
            }

            campaign.LifecycleStatus = status == "ACTIVE" ? null : status;
            campaign.LaunchConfirmations = null;
            campaign.LaunchReadyNotifiedAt = null;
            campaign.UpdatedAt = DateTimeOffset.UtcNow;
            var change = new CampaignLifecycleView(status, reason, nextDate, campaign.UpdatedAt, shiftSchedule);
            Audit(campaign, actor, LifecycleChanged, snapshot: JsonSerializer.Serialize(change, SnapshotJson));
            var staff = members.Where(member => member.Roles.Contains("OWNER") || campaign.Assignments.Any(assignment =>
                assignment.UserId == member.UserId && assignment.MembershipId == member.MembershipId &&
                assignment.RevokedAt == null && member.Roles.Contains(assignment.Role))).Select(member => member.UserId);
            foreach (var user in registered.Concat(contributors).Concat(staff).Append(actor).Distinct())
            {
                var eventId = Guid.NewGuid();
                var item = new CampaignAssignmentEvent(eventId, campaign.OrganizationId, id, user, campaign.Title, [],
                    LifecycleAction: status, RefreshVolunteerWaitlist: status == "ACTIVE" && user == actor);
                db.AssignmentNotifications.Add(new CampaignNotification
                {
                    Id = eventId, Payload = JsonSerializer.Serialize(item, SnapshotJson), NextAttemptAt = campaign.UpdatedAt
                });
            }
            await repository.Save(token);
            return View(campaign);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new ApiException(503, "Chưa cập nhật được trạng thái. Vui lòng tải lại hồ sơ rồi thử lại.");
        }
        finally
        {
            await Task.WhenAll(
                ReleaseLifecycleHold("launch-volunteer", rosterPath, rosterHold),
                ReleaseLifecycleHold("launch-donation", fundsPath, fundsHold));
        }
    }

    private static void ShiftPublishedDates(Campaign campaign, DateOnly date, DateOnly today, Guid actor)
    {
        if (campaign.StartDate is not { } oldDate)
            throw new ApiException(409, "Chiến dịch chưa có lịch đã duyệt để dịch sang ngày mới.");
        var (_, snapshot) = PublicScheduleSnapshot(campaign);
        var difference = date.DayNumber - oldDate.DayNumber;
        DateOnly? Shift(DateOnly? value) => value?.AddDays(difference);
        OperationsPlan ShiftOperations(OperationsPlan plan) => plan with
        {
            Days = plan.Days.Select(day => day with { Date = Shift(day.Date) }).ToArray(),
            RecruitmentOpensOn = Shift(plan.RecruitmentOpensOn)
        };
        BudgetPlan ShiftBudget(BudgetPlan plan) => plan with
        {
            Fundraising = plan.Fundraising with
            {
                OpensOn = Shift(plan.Fundraising.OpensOn),
                ClosesOn = Shift(plan.Fundraising.ClosesOn)
            }
        };
        try
        {
            var revised = snapshot with { Operations = ShiftOperations(snapshot.Operations), Budget = ShiftBudget(snapshot.Budget) };
            if (revised.Operations.Days.Any(day => IsApprovedExecutionDay(day) && day.Date < today))
                throw new ApiException(400, "Lịch mới phải đưa mọi ngày hoạt động đã duyệt về hôm nay hoặc sau đó.");
            campaign.StartDate = date;
            campaign.EndDate = Shift(campaign.EndDate);
            campaign.OperationsPlan = JsonSerializer.Serialize(ShiftOperations(ReadOperationsPlan(campaign)), SnapshotJson);
            if (ReadBudgetPlan(campaign) is { } budget)
                campaign.BudgetPlan = JsonSerializer.Serialize(ShiftBudget(budget), SnapshotJson);
            Audit(campaign, actor, FinalSubmitAction, snapshot: JsonSerializer.Serialize(revised, SnapshotJson));
        }
        catch (ArgumentOutOfRangeException)
        {
            throw new ApiException(400, "Ngày mới vượt phạm vi lịch đã duyệt.");
        }
    }

    private async Task<T?> LifecyclePeer<T>(string client, string path, object? body, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(body is null ? HttpMethod.Get : HttpMethod.Post, path);
            if (body is not null) request.Content = JsonContent.Create(body);
            using var response = await clients.CreateClient(client).SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.Conflict)
                throw new ApiException(409, "Dữ liệu tham gia đang được cập nhật. Vui lòng thử lại.");
            response.EnsureSuccessStatusCode();
            return response.StatusCode == HttpStatusCode.NoContent ? default : await response.Content.ReadFromJsonAsync<T>(ct);
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is HttpRequestException or JsonException or OperationCanceledException)
        {
            throw new ApiException(503, "Chưa kết nối được bộ phận tình nguyện hoặc quyên góp. Vui lòng thử lại.");
        }
    }

    private async Task ReleaseLifecycleHold(string client, string path, object? hold)
    {
        if (hold is null) return;
        using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        try { await LifecyclePeer<object>(client, path + "/release", hold, cleanup.Token); }
        catch (Exception error) when (error is ApiException or OperationCanceledException) { /* The hold expires after 30 seconds. */ }
    }
}
