using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using StackExchange.Redis;

namespace Shared;

public sealed record FileIncidentSource(string Service, string Kind, Guid RecordId,
    Guid? ScopeId = null, Guid? Recipient = null, string? ReplacePath = null);

public sealed record FileIncident(string Id, string Service, string Kind, Guid RecordId, Guid? ScopeId,
    string? ReplacePath, DateTimeOffset DetectedAt, bool Resolved = false, string? Resolution = null);
public sealed record FileIncidentNotice(Guid EventId, Guid UserId, Guid OrganizationId);

public sealed class FileIncidents(IConfiguration configuration, ILogger<FileIncidents> logger) : IDisposable
{
    private const string Prefix = "file-incidents:v1:";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly Lazy<Task<ConnectionMultiplexer>> connection = new(() =>
        ConnectionMultiplexer.ConnectAsync(configuration.GetConnectionString("Redis") ?? "localhost:6379,abortConnect=false"));

    private async Task<IDatabase> Database(CancellationToken ct) => (await connection.Value.WaitAsync(ct)).GetDatabase();

    private static string SourceKey(FileIncidentSource source) => $"{source.Service}:{source.Kind}:{source.ScopeId:N}:{source.RecordId:N}";

    public async Task Record(FileIncidentSource source, string digest, CancellationToken ct)
    {
        var locator = SourceKey(source);
        var id = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes($"{locator}:{digest}")));
        var now = DateTimeOffset.UtcNow;
        var row = new FileIncident(id, source.Service, source.Kind, source.RecordId, source.ScopeId, source.ReplacePath, now);
        var notice = source.Recipient is Guid recipient
            ? JsonSerializer.Serialize(new FileIncidentNotice(Guid.NewGuid(), recipient,
                source.Service == "organization" ? source.ScopeId ?? Guid.Empty : Guid.Empty), Json) : "";
        var database = await Database(ct);
        await database.ScriptEvaluateAsync("""
            if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 1 then
              if ARGV[4] ~= '' then
                redis.call('ZADD', KEYS[2], ARGV[3], ARGV[1])
                redis.call('HSET', KEYS[3], ARGV[1], ARGV[4])
              end
              for i = 4, #KEYS - 1 do redis.call('ZADD', KEYS[i], ARGV[3], ARGV[1]) end
              redis.call('SADD', KEYS[#KEYS], ARGV[1])
            end
            """, Keys(source, locator), [id, JsonSerializer.Serialize(row, Json), now.ToUnixTimeMilliseconds(), notice]).WaitAsync(ct);
    }

    private static RedisKey[] Keys(FileIncidentSource source, string locator)
    {
        List<RedisKey> keys = [Prefix + "rows", Prefix + "pending-notices", Prefix + "notice-payloads",
            Prefix + "all", Prefix + "service:" + source.Service];
        if (source.ScopeId is Guid scope)
        {
            keys.Add(Prefix + $"scope:{scope:N}");
            keys.Add(Prefix + $"service:{source.Service}:scope:{scope:N}");
        }
        if (source.Recipient is Guid user) keys.Add(Prefix + $"recipient:{user:N}");
        keys.Add(Prefix + "source:" + locator);
        return keys.ToArray();
    }

    public async Task<(string Key, FileIncidentNotice Notice)[]> PendingNotices(CancellationToken ct)
    {
        var database = await Database(ct);
        var keys = await database.SortedSetRangeByRankAsync(Prefix + "pending-notices", 0, 19).WaitAsync(ct);
        if (keys.Length == 0) return [];
        var payloads = await database.HashGetAsync(Prefix + "notice-payloads", keys).WaitAsync(ct);
        var notices = new List<(string, FileIncidentNotice)>(keys.Length);
        for (var index = 0; index < keys.Length; index++)
            if (payloads[index].HasValue && JsonSerializer.Deserialize<FileIncidentNotice>((string)payloads[index]!, Json) is { } notice)
                notices.Add((keys[index].ToString(), notice));
        return notices.ToArray();
    }

    public async Task AcknowledgeNotice(string key, CancellationToken ct)
    {
        var database = await Database(ct);
        await database.ScriptEvaluateAsync("""
            redis.call('ZREM', KEYS[1], ARGV[1])
            redis.call('HDEL', KEYS[2], ARGV[1])
            """, [Prefix + "pending-notices", Prefix + "notice-payloads"], [key]).WaitAsync(ct);
    }

    public async Task Resolve(FileIncidentSource source, CancellationToken ct, bool removed = false)
    {
        try
        {
            var database = await Database(ct);
            await database.ScriptEvaluateAsync("""
                for _, id in ipairs(redis.call('SMEMBERS', KEYS[1])) do
                  redis.call('SADD', KEYS[2], id)
                  redis.call('HSET', KEYS[3], id, ARGV[1])
                end
                redis.call('DEL', KEYS[1])
                """, [Prefix + "source:" + SourceKey(source), Prefix + "resolved", Prefix + "resolutions"],
                [removed ? "REMOVED" : "REPLACED"]).WaitAsync(ct);
        }
        catch (Exception error) when (error is RedisException or TimeoutException)
        {
            logger.LogWarning(error, "Could not close incident for file {RecordId}", source.RecordId);
        }
    }

    public async Task<(FileIncident[] Items, long Total)> List(Guid? recipient, string? service, Guid? scope, int page, CancellationToken ct)
    {
        var index = recipient is Guid user ? $"recipient:{user:N}" : (service, scope) switch
        {
            (not null, Guid id) => $"service:{service}:scope:{id:N}",
            (not null, _) => $"service:{service}",
            (_, Guid id) => $"scope:{id:N}",
            _ => "all"
        };
        const int pageSize = 20;
        var offset = (page - 1L) * pageSize;
        var database = await Database(ct);
        var keys = await database.SortedSetRangeByRankAsync(Prefix + index, offset, offset + pageSize - 1, Order.Descending).WaitAsync(ct);
        if (keys.Length == 0)
            return ([], await database.SortedSetLengthAsync(Prefix + index).WaitAsync(ct));
        var readRows = database.HashGetAsync(Prefix + "rows", keys);
        var readResolved = database.SetContainsAsync(Prefix + "resolved", keys);
        var readResolutions = database.HashGetAsync(Prefix + "resolutions", keys);
        await Task.WhenAll(readRows, readResolved, readResolutions).WaitAsync(ct);
        var values = await readRows;
        var resolved = await readResolved;
        var resolutions = await readResolutions;
        var items = new List<FileIncident>(keys.Length);
        for (var i = 0; i < keys.Length; i++)
            if (values[i].HasValue && JsonSerializer.Deserialize<FileIncident>((string)values[i]!, Json) is { } item)
                items.Add(item with
                {
                    Resolved = resolved[i],
                    Resolution = resolved[i] ? (string?)resolutions[i] ?? "REPLACED" : null
                });
        return (items.ToArray(), await database.SortedSetLengthAsync(Prefix + index).WaitAsync(ct));
    }

    public void Dispose()
    {
        if (connection.IsValueCreated && connection.Value.IsCompletedSuccessfully)
            connection.Value.Result.Dispose();
    }
}
