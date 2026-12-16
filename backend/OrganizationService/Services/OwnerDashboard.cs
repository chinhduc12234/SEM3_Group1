using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Contracts;
using OrganizationService.Data;
using Shared;

namespace OrganizationService.Services;

public sealed record OwnerPeopleRole(string Role, int Count);
public sealed record OwnerPeopleMetrics(int Total, int Active, int Suspended, int PendingInvitations, OwnerPeopleRole[] Roles);
public sealed record OwnerDataSource<T>(string Status, T? Data) where T : class;
public sealed record OwnerDashboardView(OwnerDashboardPeriod Period, OwnerPeopleMetrics People,
    OwnerDataSource<OwnerCampaignMetrics> Campaigns, OwnerDataSource<OwnerDonationMetrics> Donations,
    OwnerDataSource<OwnerVolunteerMetrics> Volunteers);
public sealed record OwnerVolunteerGroupView(string Name, int Target, int MinimumConfirmed, int? Confirmed);
public sealed record OwnerVolunteerCampaignView(Guid Id, string Title, string Stage, OwnerVolunteerMetrics? Metrics,
    OwnerVolunteerGroupView[] Groups);
public sealed record OwnerVolunteerView(OwnerDashboardPeriod Period, string CampaignSource, string VolunteerSource,
    OwnerVolunteerMetrics? Totals, OwnerVolunteerRates? Rates, OwnerVolunteerCampaignView[] Campaigns);

public sealed class OwnerDashboard(OrganizationDb db, WorkspaceAccess access, IHttpClientFactory clients, ILogger<OwnerDashboard> logger)
{
    public async Task<OwnerDashboardView> Read(Guid id, OrganizationActor actor, DateOnly? from, DateOnly? to, CancellationToken ct,
        Guid? campaignId = null)
    {
        await access.Require(id, actor, false, "OWNER");
        var now = DateTimeOffset.UtcNow;
        var period = ReportPeriod(from, to, now);

        var campaignTask = Fetch<OwnerCampaignDashboard>("owner-campaign", $"campaigns/{id}", new OwnerCampaignScope(period, campaignId), ct);
        var people = await People(id, now, ct);
        var campaign = await campaignTask;
        if (campaign is null) return new(period, people, Source<OwnerCampaignMetrics>(null),
            Source<OwnerDonationMetrics>(null), Source<OwnerVolunteerMetrics>(null));

        var donations = Fetch<OwnerDonationMetrics>("owner-donation", "donations",
            new OwnerDashboardScope(campaign.CampaignIds, period), ct);
        var volunteers = Fetch<OwnerVolunteerMetrics>("owner-volunteer", "volunteers",
            new OwnerDashboardScope(campaign.CampaignIds, period, campaign.TeamAttendance), ct);
        await Task.WhenAll(donations, volunteers);
        return new(period, people, Source(campaign.Metrics), Source(await donations), Source(await volunteers));
    }

    public async Task<(OwnerDashboardPeriod Period, OwnerOperationsRow[]? Data)> Operations(Guid id, OrganizationActor actor,
        DateOnly? from, DateOnly? to, Guid? campaignId, CancellationToken ct)
    {
        await access.Require(id, actor, false, "OWNER");
        var period = ReportPeriod(from, to, DateTimeOffset.UtcNow);
        return (period, await Fetch<OwnerOperationsRow[]>("owner-campaign", $"campaigns/{id}/operations",
            new OwnerCampaignScope(period, campaignId), ct));
    }

    public async Task<OwnerVolunteerView> Volunteers(Guid id, OrganizationActor actor,
        DateOnly? from, DateOnly? to, Guid? campaignId, CancellationToken ct)
    {
        await access.Require(id, actor, false, "OWNER");
        var period = ReportPeriod(from, to, DateTimeOffset.UtcNow);
        var scope = await Fetch<OwnerVolunteerCampaignScope>("owner-campaign", $"campaigns/{id}/volunteers",
            new OwnerCampaignScope(period, campaignId), ct);
        if (scope is null) return new(period, "unavailable", "unavailable", null, null, []);
        var metrics = await Fetch<OwnerVolunteerBreakdown>("owner-volunteer", "volunteers/breakdown",
            new OwnerDashboardScope(scope.Campaigns.Select(row => row.Id).ToArray(), period, scope.TeamAttendance), ct);
        var campaigns = metrics?.Campaigns.ToDictionary(row => row.CampaignId);
        var groups = metrics?.Groups.ToDictionary(row => (row.CampaignId, row.GroupId), row => row.Confirmed);
        return new(period, "available", Source(metrics).Status, metrics?.Totals, metrics?.Rates,
            scope.Campaigns.Select(row => new OwnerVolunteerCampaignView(row.Id, row.Title, row.Stage,
                campaigns?.GetValueOrDefault(row.Id)?.Metrics, row.Groups.Select(group =>
                    new OwnerVolunteerGroupView(group.Name, group.Target, group.MinimumConfirmed,
                        groups?.GetValueOrDefault((row.Id, group.Id)))).ToArray())).ToArray());
    }

    public async Task<(OwnerDashboardPeriod Period, OwnerFinanceCampaign[]? Campaigns, OwnerFinanceDonationData? Donations)> Finance(
        Guid id, OrganizationActor actor, DateOnly? from, DateOnly? to, Guid? campaignId, string? stage, CancellationToken ct)
    {
        await access.Require(id, actor, false, "OWNER");
        var period = ReportPeriod(from, to, DateTimeOffset.UtcNow);
        var campaigns = await Fetch<OwnerFinanceCampaign[]>("owner-campaign", $"campaigns/{id}/finance",
            new OwnerFinanceFilter(period, campaignId, stage), ct);
        if (campaigns is null) return (period, null, null);
        var donations = await Fetch<OwnerFinanceDonationData>("owner-donation", "finance",
            new OwnerDashboardScope(campaigns.Select(row => row.Id).ToArray(), period), ct);
        return (period, campaigns, donations);
    }

    internal static OwnerDashboardPeriod ReportPeriod(DateOnly? from, DateOnly? to, DateTimeOffset now)
    {
        var today = DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(7)).Date);
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        if (from.HasValue != to.HasValue) throw new ApiException(400, "Chọn cả ngày bắt đầu và ngày kết thúc.");
        var period = new OwnerDashboardPeriod(from ?? monthStart, to ?? monthStart.AddMonths(1).AddDays(-1));
        period.Bounds();
        return period;
    }

    private async Task<OwnerPeopleMetrics> People(Guid organizationId, DateTimeOffset now, CancellationToken ct)
    {
        var members = await db.Members.AsNoTracking().Where(row => row.OrganizationId == organizationId)
            .Select(row => new { row.IsActive, row.Role, Roles = row.Roles.Select(role => role.Role).ToArray() })
            .ToArrayAsync(ct);
        var active = members.Count(row => row.IsActive);
        var pending = await db.Invitations.CountAsync(row => row.OrganizationId == organizationId &&
            row.State == "PENDING" && row.ExpiresAt > now, ct);
        var byRole = members.Where(row => row.IsActive)
            .SelectMany(row => row.Role == "OWNER" ? ["OWNER"] : row.Roles.Distinct())
            .GroupBy(role => role).OrderBy(group => group.Key)
            .Select(group => new OwnerPeopleRole(group.Key, group.Count())).ToArray();
        return new(members.Length, active, members.Length - active, pending, byRole);
    }

    internal async Task<T?> Fetch<T>(string client, string path, object request, CancellationToken ct) where T : class
    {
        try
        {
            using var response = await clients.CreateClient(client).PostAsJsonAsync(path, request, ct);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<T>(ct);
        }
        catch (Exception error) when (!ct.IsCancellationRequested &&
            error is HttpRequestException or OperationCanceledException or JsonException)
        {
            logger.LogWarning("Dashboard data from {Source} unavailable ({ErrorType}).", client, error.GetType().Name);
            return null;
        }
    }

    internal static OwnerDataSource<T> Source<T>(T? data) where T : class =>
        new(data is null ? "unavailable" : "available", data);
}
