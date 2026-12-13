using System.Security.Cryptography;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Logging;
using StackExchange.Redis;

namespace Shared;

public sealed class StoredFileScreening(UploadMalwareScanner scanner, IDistributedCache cache, FileIncidents incidents, ILogger<StoredFileScreening> logger)
{
    private static readonly DistributedCacheEntryOptions CleanLifetime = new() { AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(24) };
    private static readonly byte[] Present = [1];
    internal static string BlockedKey(string digest) => $"file-screening:v1:blocked:{digest}";

    public async Task EnsureAllowed(byte[] content, CancellationToken ct, FileIncidentSource? source = null)
    {
        if (!await IsAllowed(content, ct, source: source))
            throw new ApiException(403, "Tệp này đã bị chặn sau khi kiểm tra an toàn.");
    }

    public async Task<bool> IsAllowed(byte[] content, CancellationToken ct, bool rescan = false, FileIncidentSource? source = null)
    {
        var digest = Convert.ToHexString(SHA256.HashData(content));
        if (await IsAllowed(content, digest, ct, rescan)) return true;
        if (source is not null)
        {
            try { await incidents.Record(source, digest, ct); }
            catch (Exception error) when (!rescan && error is RedisException or TimeoutException)
            {
                logger.LogWarning(error, "Could not report blocked file {RecordId}", source.RecordId);
            }
        }
        return false;
    }

    private async Task<bool> IsAllowed(byte[] content, string digest, CancellationToken ct, bool rescan)
    {
        var blockedKey = BlockedKey(digest);
        var cleanKey = $"file-screening:v1:clean:{digest}";
        try
        {
            if (await cache.GetAsync(blockedKey, ct) is not null) return false;
            if (!rescan && await cache.GetAsync(cleanKey, ct) is not null)
                return await cache.GetAsync(blockedKey, ct) is null;
            if (!await scanner.IsClean(content, ct))
            {
                // Independent keys keep a concurrent clean result from overwriting a block.
                await cache.SetAsync(blockedKey, Present, new DistributedCacheEntryOptions(), ct);
                return false;
            }
            await cache.SetAsync(cleanKey, Present, CleanLifetime, ct);
            return await cache.GetAsync(blockedKey, ct) is null;
        }
        catch (Exception error) when (error is RedisException or TimeoutException)
        {
            logger.LogWarning(error, "Could not access stored file verdicts");
            throw new ApiException(503, "Kết quả kiểm tra tệp tạm thời không sẵn sàng.");
        }
    }
}
