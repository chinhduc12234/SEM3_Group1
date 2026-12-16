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

public sealed record OwnerAuditItem(Guid Id, string? ActorName, Guid ActorId, Guid? CampaignId, string? CampaignTitle,
    string Action, DateTimeOffset At);

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}/workspace/owner-audit")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OwnerAuditController(OwnerDashboard dashboard, WorkspaceAccess access, IdentityDirectory directory,
    OrganizationDb db) : ControllerBase
{
    private const int PageSize = 20;
    private const int MaxRows = 2000;

    [HttpGet]
    public async Task<object> Read(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId, Guid? actorId,
        [MaxLength(100)] string? action, [MaxLength(200)] string? search, [Range(1, MaxRows / PageSize)] int page = 1,
        CancellationToken ct = default)
    {
        var (records, period, count, complete) = await Search(id, from, to, campaignId, actorId, action, search,
            (page - 1) * PageSize, PageSize, ct);
        return new { items = records, period, totalCount = count, page, pageSize = PageSize, maxRows = MaxRows, complete };
    }

    [HttpGet("export")]
    public async Task<IActionResult> Export(Guid id, DateOnly? from, DateOnly? to, Guid? campaignId, Guid? actorId,
        [MaxLength(100)] string? action, [MaxLength(200)] string? search, CancellationToken ct)
    {
        var (items, period, count, complete) = await Search(id, from, to, campaignId, actorId, action, search, 0, MaxRows, ct);
        if (!complete) throw new ApiException(503, "Chờ nguồn nhật ký chiến dịch hoạt động trước khi xuất.");
        if (count > MaxRows) throw new ApiException(400, "Thu hẹp bộ lọc để xuất tối đa 2.000 bản ghi.");
        object?[][] header = [["Thời gian", "Người thực hiện", "Hành động", "Chiến dịch"]];
        var rows = items.Select(row => new object?[] { row.At.ToOffset(TimeSpan.FromHours(7)).ToString("O", CultureInfo.InvariantCulture),
            row.ActorName, row.Action, row.CampaignTitle });
        return File(OwnerReportFiles.Csv(header.Concat(rows)), "text/csv; charset=utf-8",
            FormattableString.Invariant($"give-aid-audit-{period.From:yyyy-MM-dd}-{period.To:yyyy-MM-dd}.csv"));
    }

    private async Task<(OwnerAuditItem[] Items, OwnerDashboardPeriod Period, int Count, bool Complete)> Search(Guid id,
        DateOnly? from, DateOnly? to, Guid? campaignId, Guid? actorId, string? action, string? search, int skip, int take, CancellationToken ct)
    {
        await access.Require(id, OrganizationActor.From(User), false, "OWNER");
        var period = OwnerDashboard.ReportPeriod(from, to, DateTimeOffset.UtcNow);
        var (start, end) = period.Bounds();
        var filter = new OwnerAuditFilter(period, campaignId, actorId, action?.Trim(), search?.Trim(), skip + take);
        var campaign = dashboard.Fetch<OwnerAuditSource>("owner-campaign", $"campaigns/{id}/audit", filter, ct);
        var local = Array.Empty<OwnerAuditEntry>();
        var count = 0;
        if (campaignId is null)
        {
            var query = db.Activities.AsNoTracking().Where(row => row.OrganizationId == id && row.At >= start && row.At < end &&
                (!actorId.HasValue || row.ActorUserId == actorId) && (filter.Action == null || row.Action == filter.Action) &&
                (filter.Search == null || row.Action.Contains(filter.Search)));
            local = await query.OrderByDescending(row => row.At).ThenBy(row => row.Id.ToString()).Take(filter.Limit)
                .Select(row => new OwnerAuditEntry(row.Id, row.ActorUserId, null, null, row.Action, row.At)).ToArrayAsync(ct);
            count = await query.CountAsync(ct);
        }
        var remote = await campaign;
        var page = local.Concat(remote?.Entries ?? []).OrderByDescending(row => row.At).ThenBy(row => row.Id.ToString(), StringComparer.Ordinal)
            .Skip(skip).Take(take).ToArray();
        Dictionary<Guid, DirectoryAccount> names;
        try { names = await directory.Read(page.Select(row => row.ActorId), ct); }
        catch (Exception error) when (!ct.IsCancellationRequested && error is ApiException or HttpRequestException or OperationCanceledException)
        { names = []; }
        return (page.Select(row => new OwnerAuditItem(row.Id, names.GetValueOrDefault(row.ActorId)?.FullName, row.ActorId,
            row.CampaignId, row.CampaignTitle, row.Action, row.At)).ToArray(), period, count + (remote?.TotalCount ?? 0), remote is not null);
    }
}
