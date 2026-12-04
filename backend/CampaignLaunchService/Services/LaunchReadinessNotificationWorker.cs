namespace CampaignLaunchService.Services;

public sealed class LaunchReadinessNotificationWorker(IServiceScopeFactory scopes,
    ILogger<LaunchReadinessNotificationWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<LaunchReadinessService>().NotifyReady(ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception ex)
            {
                logger.LogWarning("Launch readiness notification check will retry ({ErrorType}).", ex.GetType().Name);
            }
        }
        while (await timer.WaitForNextTickAsync(ct));
    }
}
