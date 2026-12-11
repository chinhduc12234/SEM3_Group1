using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Distributed;
using StackExchange.Redis;

namespace Shared;

public static class DependencyReadiness
{
    public static async Task<IResult> Check(IDistributedCache cache, Func<CancellationToken, Task<bool>> dependency,
        CancellationToken requestAborted)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
        timeout.CancelAfter(TimeSpan.FromSeconds(2));
        try
        {
            // A cache miss still proves the session registry can answer without mutating it.
            await cache.GetAsync("health:session-registry", timeout.Token).WaitAsync(timeout.Token);
            if (await dependency(timeout.Token).WaitAsync(timeout.Token)) return Results.Ok();
        }
        catch (Exception ex) when (!requestAborted.IsCancellationRequested &&
            ex is RedisException or TimeoutException or HttpRequestException or OperationCanceledException)
        {
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }
}
