using Shared;

namespace NotificationService.Services;

public sealed class FileIncidentNoticeWorker(IServiceScopeFactory scopes, FileIncidents incidents,
    ILogger<FileIncidentNoticeWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        while (await timer.WaitForNextTickAsync(ct))
        {
            try
            {
                foreach (var (key, notice) in await incidents.PendingNotices(ct))
                {
                    await using var scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<OrganizationEventReceiver>().ReceiveFileIncident(notice, ct);
                    await incidents.AcknowledgeNotice(key, ct);
                }
            }
            catch (Exception error) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning(error, "Could not deliver file incident notifications");
            }
        }
    }
}
