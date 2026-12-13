using System.Security.Cryptography;
using Microsoft.Extensions.Logging;

namespace Shared;

public sealed class StoredFileScanRun(StoredFileScreening screening, ILogger<StoredFileScanRun> logger)
{
    private int clean;
    private int blocked;
    private int unreadable;

    public async Task Inspect(string kind, Guid id, Func<ValueTask<byte[]>> read, CancellationToken ct, FileIncidentSource? source = null)
    {
        byte[] content;
        try { content = await read(); }
        catch (Exception error) when (error is CryptographicException or FormatException or IOException or UnauthorizedAccessException or ApiException)
        {
            Unreadable(kind, id);
            return;
        }
        if (await screening.IsAllowed(content, ct, rescan: true, source: source)) clean++;
        else
        {
            blocked++;
            logger.LogWarning("Blocked stored file {FileKind} {RecordId}", kind, id);
        }
    }

    public void Unreadable(string kind, Guid id)
    {
        unreadable++;
        logger.LogWarning("Could not read stored file {FileKind} {RecordId}", kind, id);
    }

    public int Finish()
    {
        logger.LogInformation("Stored file scan completed: {Clean} clean, {Blocked} blocked, {Unreadable} unreadable",
            clean, blocked, unreadable);
        return unreadable == 0 ? 0 : 1;
    }
}
