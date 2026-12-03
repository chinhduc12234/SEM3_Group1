using System.Globalization;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed class CampaignOperationalReminderWorker(IServiceScopeFactory scopes,
    ILogger<CampaignOperationalReminderWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        do
        {
            try { await SendUpcoming(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                logger.LogWarning("Operational campaign reminders will retry ({ErrorType}).", ex.GetType().Name);
            }
        }
        while (await timer.WaitForNextTickAsync(ct));
    }

    private async Task SendUpcoming(CancellationToken ct)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        string IsoDate(DateOnly date) => "\"" + date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + "\"";
        // Approved plan days can include dates outside the campaign's top-level range.
        // The per-campaign check uses its timezone and the current approved schedule.
        var before = IsoDate(utc);
        var middle = IsoDate(utc.AddDays(1));
        var after = IsoDate(utc.AddDays(2));
        Guid? cursor = null;
        while (!ct.IsCancellationRequested)
        {
            var ids = await CampaignsWithUpcomingDays(before, middle, after, cursor, ct);
            if (ids.Length == 0) return;
            foreach (var id in ids)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<ICampaignApplication>().QueueOperationalReminder(id, ct);
                }
                catch (ApiException ex) when (ex.Status == 409)
                {
                    // A concurrent writer changed the campaign; reevaluate on the next tick.
                }
                catch (Exception ex) when (!ct.IsCancellationRequested)
                {
                    logger.LogWarning("Operational reminder for {CampaignId} will retry ({ErrorType}).", id, ex.GetType().Name);
                }
            }
            cursor = ids[^1];
        }
    }

    private async Task<Guid[]> CampaignsWithUpcomingDays(string before, string middle, string after, Guid? cursor, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CampaignDb>();
        var campaigns = db.Campaigns.Where(item => item.Status == "PUBLISHED" && item.OperationsPlan != null &&
            (item.OperationsPlan.Contains(before) || item.OperationsPlan.Contains(middle) || item.OperationsPlan.Contains(after)));
        if (cursor is { } from) campaigns = campaigns.Where(item => item.Id.CompareTo(from) > 0);
        return await campaigns.OrderBy(item => item.Id).Select(item => item.Id).Take(40).ToArrayAsync(ct);
    }
}
