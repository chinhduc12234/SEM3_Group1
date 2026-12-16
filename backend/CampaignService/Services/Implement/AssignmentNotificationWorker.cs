using System.Text;
using System.Text.Json;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed class AssignmentNotificationWorker(IServiceScopeFactory scopes, IHttpClientFactory clients,
    ILogger<AssignmentNotificationWorker> logger) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { if (await Deliver(ct)) continue; }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogWarning("Campaign notifications unavailable ({ErrorType}).", ex.GetType().Name); }
            await Task.Delay(TimeSpan.FromSeconds(2), ct);
        }
    }

    private async Task<bool> Deliver(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CampaignDb>();
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), "GiveAid.Campaign.AssignmentNotifications");
        if (!await gate.Acquire(ct)) return false;
        var now = DateTimeOffset.UtcNow;
        var item = await db.AssignmentNotifications.Where(x => x.NextAttemptAt <= now)
            .OrderBy(x => x.NextAttemptAt).FirstOrDefaultAsync(ct);
        if (item is null) return false;
        try
        {
            var assignment = JsonSerializer.Deserialize<CampaignAssignmentEvent>(item.Payload, Json);
            if (assignment?.SavedRecruitmentObservedAt is { } observedAt &&
                !await db.SavedCampaigns.AnyAsync(saved => saved.CampaignId == assignment.CampaignId &&
                    saved.UserId == assignment.UserId && saved.SavedAt <= observedAt &&
                    saved.Campaign.Status == "PUBLISHED" && saved.Campaign.StartedAt == null && saved.Campaign.LifecycleStatus == null &&
                    db.SavedRecruitmentChecks.Any(check => check.CampaignId == saved.CampaignId &&
                        check.OpenGroupIds != "[]" && check.CheckedAt >= now.AddMinutes(-5)), ct))
            {
                db.AssignmentNotifications.Remove(item);
                await db.SaveChangesAsync(ct);
                return true;
            }
            if (assignment is { } queued && await Superseded(db, queued, ct))
            {
                db.AssignmentNotifications.Remove(item);
                await db.SaveChangesAsync(ct);
                return true;
            }
            if (assignment is { LifecycleAction: "ACTIVE", RefreshVolunteerWaitlist: true })
            {
                using var refreshed = await clients.CreateClient("launch-volunteer")
                    .PostAsync($"internal/launch/campaigns/{assignment.CampaignId}/refresh-waitlist", null, ct);
                refreshed.EnsureSuccessStatusCode();
            }
            using var body = new StringContent(item.Payload, Encoding.UTF8, "application/json");
            using var response = await clients.CreateClient("notifications").PostAsync("internal/notifications/campaign-assignments", body, ct);
            response.EnsureSuccessStatusCode();
            db.AssignmentNotifications.Remove(item);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            item.Attempts++;
            item.NextAttemptAt = now.AddSeconds(Math.Min(300, 5 * Math.Pow(2, Math.Min(6, item.Attempts - 1))));
            logger.LogWarning("Campaign notification {Id} will retry ({ErrorType}).", item.Id, ex.GetType().Name);
        }
        await db.SaveChangesAsync(ct);
        return true;
    }

    private static Task<bool> Superseded(CampaignDb db, CampaignAssignmentEvent item, CancellationToken ct)
    {
        var campaign = db.Campaigns.Where(row => row.Id == item.CampaignId);
        if (item.LifecycleAction is { } lifecycle)
        {
            var expected = lifecycle is "ACTIVE" or "RESUMED" ? null : lifecycle;
            return campaign.AnyAsync(row => row.LifecycleStatus != expected, ct);
        }
        if (item.OperationalNotice?.Action == "INCIDENT_ASSESS")
            return campaign.AnyAsync(row => row.LifecycleStatus != "SUSPENDED", ct);
        return item.CampaignReady || item.ScheduleChanged || item.OperationalNotice?.Action == "REMINDER"
            ? campaign.AnyAsync(row => row.LifecycleStatus != null, ct) : Task.FromResult(false);
    }
}
