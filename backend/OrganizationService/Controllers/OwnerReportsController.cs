using System.ComponentModel.DataAnnotations;
using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Contracts;
using OrganizationService.Data;
using OrganizationService.Services;
using Shared;

namespace OrganizationService.Controllers;

public sealed record OwnerReportSource(string Name, string Status);
public sealed record OwnerReport(string Organization, string Title, OwnerDashboardPeriod Period,
    DateTimeOffset GeneratedAt, string Creator, OwnerReportSource[] Sources, string[] Columns, object?[][] Rows);

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-reports")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OwnerReportsController(OwnerDashboard dashboard, WorkspaceAccess access, OrganizationDb db,
    IdentityDirectory directory) : ControllerBase
{
    private const string Kinds = "^(overview|campaigns|finance|volunteers|personnel|inventory|operations|closeout)$";
    private const string Languages = "^(vi|en)$";

    [HttpGet]
    public Task<OwnerReport> Read(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId,
        [RegularExpression(Kinds)] string kind = "overview", [RegularExpression(Languages)] string language = "vi",
        CancellationToken ct = default) => Create(id, from, to, campaignId, kind, language, ct);

    [HttpGet("export")]
    public async Task<IActionResult> Export(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId,
        [RegularExpression(Kinds)] string kind = "overview", [RegularExpression(Languages)] string language = "vi",
        [RegularExpression("^(csv|xlsx)$")] string format = "csv", CancellationToken ct = default)
    {
        var report = await Create(id, from, to, campaignId, kind, language, ct);
        if (report.Sources.Any(source => source.Status == "unavailable"))
            throw new ApiException(503, "Chờ các nguồn số liệu hoạt động trước khi xuất báo cáo.");
        var english = language == "en";
        object?[][] metadata =
        [
            [report.Organization, report.Title],
            [english ? "Period" : "Kỳ báo cáo", FormattableString.Invariant($"{report.Period.From:yyyy-MM-dd} – {report.Period.To:yyyy-MM-dd}")],
            [english ? "Generated" : "Thời gian tạo", report.GeneratedAt.ToOffset(TimeSpan.FromHours(7)).ToString("O", CultureInfo.InvariantCulture)],
            [english ? "Prepared by" : "Người tạo", report.Creator],
            [english ? "Sources" : "Nguồn dữ liệu", string.Join(", ", report.Sources.Select(source => source.Name))],
            [],
            report.Columns,
        ];
        var rows = metadata.Concat(report.Rows);
        var name = FormattableString.Invariant($"give-aid-{kind}-{report.Period.From:yyyy-MM-dd}-{report.Period.To:yyyy-MM-dd}.{format}");
        return format == "xlsx"
            ? File(OwnerReportFiles.Excel(rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name)
            : File(OwnerReportFiles.Csv(rows), "text/csv; charset=utf-8", name);
    }

    private async Task<OwnerReport> Create(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId, string kind, string language,
        CancellationToken ct)
    {
        var actor = OrganizationActor.From(User);
        var organization = await access.Require(id, actor, false, "OWNER");
        var memberName = await db.Members.AsNoTracking().Where(row => row.OrganizationId == id && row.UserId == actor.UserId && row.IsActive)
            .Select(row => row.PersonnelName).SingleAsync(ct);
        var english = language == "en";
        string L(string vi, string en) => english ? en : vi;
        if (string.IsNullOrWhiteSpace(memberName))
        {
            try { memberName = (await directory.Read([actor.UserId], ct)).GetValueOrDefault(actor.UserId)?.FullName; }
            catch (Exception error) when (!ct.IsCancellationRequested && error is HttpRequestException or OperationCanceledException or ApiException)
            {
                memberName = null;
            }
        }
        var creator = memberName ?? L("Chủ tổ chức", "Organization owner");
        var sources = new List<OwnerReportSource>();
        var rows = new List<object?[]>();
        var title = kind switch
        {
            "campaigns" => L("Chiến dịch và sự kiện", "Campaigns and events"),
            "finance" => L("Tài chính", "Finance"),
            "volunteers" => L("Tình nguyện viên", "Volunteers"),
            "personnel" => L("Nhân sự", "Personnel"),
            "inventory" => L("Hiện vật", "In-kind inventory"),
            "operations" => L("Vận hành", "Operations"),
            "closeout" => L("Tổng kết chiến dịch", "Campaign closeout"),
            _ => L("Tổng quan tổ chức", "Organization overview"),
        };
        OwnerDashboardPeriod period;
        var columns = new[] { L("Chỉ số", "Metric"), L("Giá trị", "Value") };
        void Source(string name, object? data) => sources.Add(new(name, data is not null ? "available" : "unavailable"));
        if (kind is "finance" or "inventory")
        {
            var (range, campaigns, donations) = await dashboard.Finance(id, actor, from, to, campaignId, null, ct);
            period = range;
            Source("CampaignService", campaigns);
            Source("DonationService", donations);
            if (kind == "finance")
            {
                columns = [L("Chương trình", "Program"), L("Chỉ tiêu (VND)", "Goal (VND)"), L("Dự toán (VND)", "Budget (VND)"),
                    L("Thực chi (VND)", "Actual cost (VND)"), L("Quyên góp xác nhận (VND)", "Confirmed donations (VND)")];
                var contributions = donations?.Contributions.ToLookup(row => row.CampaignId);
                foreach (var campaign in campaigns ?? [])
                    rows.Add([campaign.Title, campaign.Goal, campaign.Costs.Sum(cost => cost.Estimated),
                        campaign.Costs.Sum(cost => cost.Actual), contributions?[campaign.Id].Sum(value => value.Amount)]);
            }
            else
            {
                columns = [L("Chương trình", "Program"), L("Hạng mục", "Item"), L("Đơn vị", "Unit"), L("Đã nhận", "Received"),
                    L("Đã bàn giao", "Handed over"), L("Còn lại", "Remaining")];
                var stock = donations?.Stock.ToLookup(row => row.CampaignId);
                foreach (var campaign in campaigns ?? [])
                {
                    var items = stock?[campaign.Id].ToDictionary(row => row.BudgetItemId);
                    foreach (var target in campaign.Targets.Where(row => row.Unit is not null))
                    {
                        var value = items?.GetValueOrDefault(target.Id);
                        rows.Add([campaign.Title, target.Name, target.Unit, items is null ? null : value?.Received ?? 0,
                            items is null ? null : value?.HandedOver ?? 0,
                            items is null ? null : (value?.Received ?? 0) - (value?.HandedOver ?? 0)]);
                    }
                }
            }
        }
        else if (kind is "operations" or "closeout" || kind == "personnel" && campaignId.HasValue)
        {
            var (range, campaigns) = await dashboard.Operations(id, actor, from, to, campaignId, ct);
            period = range;
            Source("CampaignService", campaigns);
            columns = kind switch
            {
                "personnel" => [L("Chương trình", "Program"), L("Người được phân công", "Assigned people")],
                "closeout" => [L("Chương trình", "Program"), L("Ngày duyệt tổng kết", "Closeout approval date"),
                    L("Hoạt động hoàn thành", "Completed activities"), L("Hoạt động hủy", "Cancelled activities"),
                    L("Lượt tham gia", "Attendances"), L("Thực chi (VND)", "Actual cost (VND)")],
                _ => [L("Chương trình", "Program"), L("Hoạt động hoàn thành", "Completed activities"),
                    L("Hoạt động hủy", "Cancelled activities"), L("Hoạt động còn mở", "Open activities")],
            };
            foreach (var campaign in campaigns ?? [])
            {
                if (kind == "closeout" && !campaign.CloseoutApproved) continue;
                rows.Add(kind switch
                {
                    "personnel" => [campaign.Title, campaign.Staff],
                    "closeout" => [campaign.Title, campaign.ClosedAt?.ToOffset(TimeSpan.FromHours(7)).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                        campaign.Completed, campaign.Cancelled, campaign.VolunteerAttendances, campaign.ActualExpenses],
                    _ => [campaign.Title, campaign.Completed, campaign.Cancelled, campaign.Open],
                });
            }
        }
        else
        {
            var view = await dashboard.Read(id, actor, from, to, ct, campaignId);
            period = view.Period;
            if (kind is "overview" or "campaigns")
            {
                Source("CampaignService", view.Campaigns.Data);
                rows.Add([L("Chiến dịch", "Campaigns"), view.Campaigns.Data?.Campaigns]);
                rows.Add([L("Sự kiện", "Events"), view.Campaigns.Data?.Events]);
                if (kind == "campaigns")
                    foreach (var stage in view.Campaigns.Data?.Stages ?? [])
                        rows.Add([Stage(stage.Stage, english), stage.Count]);
            }
            if (kind is "overview" or "volunteers")
            {
                Source("VolunteerService", view.Volunteers.Data);
                var data = view.Volunteers.Data;
                rows.Add([L("Hồ sơ đăng ký", "Volunteer applications"), data?.Registrations]);
                rows.Add([L("Hồ sơ được chấp thuận", "Approved applications"), data?.Approved]);
                rows.Add([L("Hồ sơ đang chờ", "Pending applications"), data?.Waiting]);
                rows.Add([L("Người đã tham gia", "Unique attendees"), data?.AttendingPeople]);
                rows.Add([L("Người hoàn thành nhiệm vụ", "People who completed tasks"), data?.CompletingPeople]);
            }
            if (kind == "overview")
            {
                Source("DonationService", view.Donations.Data);
                rows.Add([L("Quyên góp xác nhận (VND)", "Confirmed donations (VND)"), view.Donations.Data?.ConfirmedAmount]);
                rows.Add([L("Dự toán (VND)", "Budget (VND)"), view.Campaigns.Data?.EstimatedExpenses]);
            }
            if (kind == "personnel" || kind == "overview" && !campaignId.HasValue)
            {
                Source("OrganizationService", view.People);
                rows.Add([L("Nhân sự hiện tại", "Active members"), view.People.Active]);
                rows.Add([L("Lời mời đang chờ", "Pending invitations"), view.People.PendingInvitations]);
                if (kind == "personnel")
                    rows.AddRange(view.People.Roles.Select(row => new object?[] { Role(row.Role, english), row.Count }));
            }
        }
        return new(organization.Profile.LegalName, title, period, DateTimeOffset.UtcNow, creator, sources.ToArray(), columns, rows.ToArray());
    }

    private static string Stage(string stage, bool english)
    {
        var (vi, en) = stage switch
        {
            "DRAFT" => ("Bản nháp", "Draft"),
            "PENDING_CONCEPT_APPROVAL" => ("Chờ duyệt ý tưởng", "Concept review"),
            "CONCEPT_APPROVED" => ("Chờ phân công", "Assignment pending"),
            "NEEDS_REVISION" or "FINAL_REVISION" => ("Cần chỉnh sửa", "Revision requested"),
            "PLANNING" => ("Lập kế hoạch", "Planning"),
            "PENDING_FINAL_REVIEW" => ("Chờ duyệt cuối", "Final review"),
            "FINAL_APPROVED" => ("Chờ công bố", "Publication pending"),
            "FINAL_REJECTED" or "REJECTED" => ("Đã từ chối", "Rejected"),
            "RECRUITING" or "PUBLISHED" => ("Đã công bố", "Published"),
            "RUNNING" => ("Đang diễn ra", "Running"),
            "SUSPENDED" => ("Đang tạm dừng", "Suspended"),
            "POSTPONED" => ("Tạm hoãn", "Postponed"),
            "CANCELLED" => ("Đã hủy", "Cancelled"),
            "SUMMARIZING" => ("Đang tổng kết", "Summarizing"),
            "CLOSEOUT_REVIEW" => ("Chờ duyệt tổng kết", "Closeout review"),
            "CLOSED" => ("Đã kết thúc", "Closed"),
            _ => (stage, stage)
        };
        return english ? en : vi;
    }

    private static string Role(string role, bool english)
    {
        var (vi, en) = role switch
        {
            "OWNER" => ("Chủ tổ chức", "Organization owner"),
            "ORGANIZATION_MANAGER" => ("Quản lý tổ chức (đã ngừng sử dụng)", "Organization manager (retired)"),
            "CAMPAIGN_MANAGER" => ("Quản lý chiến dịch", "Campaign manager"),
            "VOLUNTEER_COORDINATOR" => ("Quản lý vận hành", "Volunteer coordinator"),
            "FINANCE_MANAGER" => ("Quản lý tài chính", "Finance manager"),
            "STAFF" => ("Nhân sự", "Staff"),
            _ => (role, role)
        };
        return english ? en : vi;
    }
}
