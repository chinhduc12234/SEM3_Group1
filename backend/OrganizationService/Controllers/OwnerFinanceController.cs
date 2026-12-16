using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using OrganizationService.Contracts;
using OrganizationService.Services;
using Shared;

namespace OrganizationService.Controllers;

public sealed record OwnerFinanceView(OwnerDashboardPeriod Period, OwnerDataSource<OwnerFinanceCampaign[]> Campaigns,
    OwnerDataSource<OwnerFinanceDonationData> Donations);

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-finance")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OwnerFinanceController(OwnerDashboard dashboard) : ControllerBase
{
    [HttpGet]
    public async Task<OwnerFinanceView> Read(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId,
        [MaxLength(40)] string? stage, CancellationToken ct)
    {
        var (period, campaigns, donations) = await dashboard.Finance(id, OrganizationActor.From(User), from, to, campaignId, stage, ct);
        return new(period, OwnerDashboard.Source(campaigns), OwnerDashboard.Source(donations));
    }

    [HttpGet("export")]
    public async Task<IActionResult> Export(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId,
        [MaxLength(40)] string? stage, CancellationToken ct)
    {
        var report = await Read(id, from, to, campaignId, stage, ct);
        if (report.Campaigns.Data is not { } campaigns || report.Donations.Data is not { } donations)
            throw new ApiException(503, "Chưa thể xuất báo cáo khi nguồn số liệu tài chính không khả dụng.");

        var contributionTotals = donations.Contributions.ToLookup(row => row.CampaignId);
        var stock = donations.Stock.ToLookup(row => row.CampaignId);
        var csv = new StringBuilder("Chiến dịch,Trạng thái,Loại,Danh mục,Chỉ tiêu,Dự toán,Thực chi,Quyên góp xác nhận,Đã nhận,Đã bàn giao,Tồn\r\n");
        foreach (var row in campaigns)
        {
            csv.AppendLine(Line(row.Title, row.Stage, "Tổng hợp", "", row.Goal,
                row.Costs.Sum(item => item.Estimated), row.Costs.Sum(item => item.Actual),
                contributionTotals[row.Id].Sum(item => item.Amount), "", "", ""));
            foreach (var cost in row.Costs)
                csv.AppendLine(Line(row.Title, row.Stage, cost.Unplanned ? "Chi phát sinh" : "Chi theo dự toán",
                    cost.Name, "", cost.Estimated, cost.Actual, "", "", "", ""));
            var targets = row.Targets.ToDictionary(item => item.Id);
            foreach (var item in stock[row.Id])
                csv.AppendLine(Line(row.Title, row.Stage, "Hiện vật", targets.GetValueOrDefault(item.BudgetItemId)?.Name ?? item.BudgetItemId.ToString(),
                    "", "", "", "", item.Received, item.HandedOver, item.Received - item.HandedOver));
        }
        return File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv.ToString())).ToArray(),
            "text/csv; charset=utf-8", $"give-aid-finance-{report.Period.From:yyyy-MM-dd}-{report.Period.To:yyyy-MM-dd}.csv");
    }

    private static string Line(params object[] values) => string.Join(',', values.Select(value => value switch
    {
        decimal amount => amount.ToString(CultureInfo.InvariantCulture),
        _ => Cell(value.ToString() ?? "")
    }));

    private static string Cell(string value)
    {
        var first = value.TrimStart().FirstOrDefault();
        if (first is '=' or '+' or '-' or '@' || value.StartsWith('\t') || value.StartsWith('\r') || value.StartsWith('\n'))
            value = "'" + value;
        return "\"" + value.Replace("\"", "\"\"") + "\"";
    }
}
