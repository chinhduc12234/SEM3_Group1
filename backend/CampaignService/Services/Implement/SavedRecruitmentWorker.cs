using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed class SavedRecruitmentWorker(IServiceScopeFactory scopes, IHttpClientFactory clients, IConfiguration configuration,
    ILogger<SavedRecruitmentWorker> logger) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private record Availability(AvailabilityGroup[] Groups);
    private record AvailabilityGroup(Guid GroupId, bool CanRegister);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var seconds = Math.Clamp(configuration.GetValue("SavedRecruitment:PollSeconds", 30), 5, 300);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(seconds));
        do
        {
            try { await Scan(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogWarning("Saved campaign scan will retry ({ErrorType}).", ex.GetType().Name); }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    private async Task Scan(CancellationToken ct)
    {
        const int pageSize = 30;
        Guid? after = null;
        while (!ct.IsCancellationRequested)
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<CampaignDb>();
            // Include approved extra days from the current plan and allow for local dates behind UTC.
            var earliest = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-1));
            var candidates = db.Database.SqlQuery<Guid>($"""
                SELECT c.Id AS [Value] FROM Campaigns c
                WHERE c.Status = 'PUBLISHED' AND c.StartedAt IS NULL AND c.LifecycleStatus IS NULL AND c.VolunteerTarget > 0
                  AND EXISTS (SELECT 1 FROM SavedCampaigns saved WHERE saved.CampaignId = c.Id)
                  AND EXISTS (
                    SELECT 1 FROM OPENJSON(c.OperationsPlan, '$.days')
                    WITH (DayDate date '$.date', ExtraReason nvarchar(1000) '$.extraReason', ExtraApprovedAt nvarchar(50) '$.extraApprovedAt') d
                    WHERE d.DayDate >= {earliest} AND (d.ExtraReason IS NULL OR d.ExtraApprovedAt IS NOT NULL)
                  )
                """);
            if (after is Guid cursor) candidates = candidates.Where(id => id.CompareTo(cursor) > 0);
            var ids = await candidates.OrderBy(id => id).Take(pageSize).ToArrayAsync(ct);
            foreach (var batch in ids.Chunk(5)) await Task.WhenAll(batch.Select(id => CheckCampaign(id, ct)));
            if (ids.Length < pageSize) return;
            after = ids[^1];
        }
    }

    private async Task CheckCampaign(Guid id, CancellationToken ct)
    {
        try
        {
            var observedAt = DateTimeOffset.UtcNow;
            using var response = await clients.CreateClient("volunteer-availability")
                .GetAsync($"api/volunteers/campaigns/{id}/availability", ct);
            if (!response.IsSuccessStatusCode && response.StatusCode != HttpStatusCode.NotFound) return;
            var availability = response.StatusCode == HttpStatusCode.NotFound
                ? null : await response.Content.ReadFromJsonAsync<Availability>(ct);
            if (response.IsSuccessStatusCode && availability?.Groups is null) return;
            var open = availability?.Groups.Where(group => group.CanRegister).Select(group => group.GroupId).ToHashSet() ?? [];

            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<CampaignDb>();
            await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Campaign.SavedRecruitment.{id:N}");
            if (!await gate.Acquire(ct)) return;
            var campaign = await db.Campaigns.AsNoTracking().Where(c => c.Id == id && c.Status == "PUBLISHED" && c.StartedAt == null && c.LifecycleStatus == null)
                .Select(c => new { c.OrganizationId, c.Title }).SingleOrDefaultAsync(ct);
            if (campaign is null) return;
            var state = await db.SavedRecruitmentChecks.FindAsync([id], ct);
            if (state is not null && state.CheckedAt >= observedAt) return;
            if (state is null)
            {
                // Establish a baseline without sending an alert for availability the user could already see.
                state = new SavedRecruitmentCheck { CampaignId = id };
                db.SavedRecruitmentChecks.Add(state);
            }
            else if (open.Except(JsonSerializer.Deserialize<Guid[]>(state.OpenGroupIds, Json) ?? []).Any())
            {
                var recipients = await db.SavedCampaigns.Where(saved => saved.CampaignId == id && saved.SavedAt <= observedAt)
                    .Select(saved => saved.UserId).ToArrayAsync(ct);
                foreach (var recipient in recipients)
                {
                    var eventId = Guid.NewGuid();
                    var payload = new CampaignAssignmentEvent(eventId, campaign.OrganizationId, id, recipient, campaign.Title, [],
                        SavedRecruitmentObservedAt: observedAt);
                    db.AssignmentNotifications.Add(new CampaignNotification
                    {
                        Id = eventId, Payload = JsonSerializer.Serialize(payload, Json), NextAttemptAt = observedAt
                    });
                }
            }
            state.CheckedAt = observedAt;
            state.OpenGroupIds = JsonSerializer.Serialize(open.Order(), Json);
            await db.SaveChangesAsync(ct);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Saved campaign availability for {CampaignId} will retry ({ErrorType}).", id, ex.GetType().Name);
        }
    }
}
