using System.Security.Cryptography;
using CampaignService.Data;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed class CampaignMediaStorage(IConfiguration configuration, IDataProtectionProvider protection,
    StoredFileScreening screening, FileIncidents incidents, ILogger<CampaignMediaStorage> logger)
{
    private readonly string root = Path.GetFullPath(configuration["CampaignUploads:Directory"] ??
        Path.Combine(AppContext.BaseDirectory, "uploads", "campaigns"));

    internal async Task<string> Write(CampaignMedia media, byte[] content, CancellationToken ct, bool sanitizedPublicImage = false)
    {
        var name = $"{Guid.NewGuid():N}{(sanitizedPublicImage ? ".public.dp" : ".dp")}";
        var encrypted = Protector(media, name).Protect(content);
        Directory.CreateDirectory(root);
        try
        {
            await File.WriteAllBytesAsync(Path.Combine(root, name), encrypted, ct);
        }
        catch
        {
            Remove(name);
            throw;
        }
        return name;
    }

    internal async Task<CampaignMedia> Read(CampaignMedia media, Guid organizationId, CancellationToken ct)
    {
        var result = await ReadStored(media, ct);
        await screening.EnsureAllowed(result.Content, ct, Source(media, organizationId));
        return result;
    }

    internal Task Resolve(CampaignMedia media, Guid organizationId) =>
        incidents.Resolve(Source(media, organizationId), CancellationToken.None);

    private static FileIncidentSource Source(CampaignMedia media, Guid organizationId)
    {
        var root = $"/organizations/{organizationId}/manage";
        var path = media.Kind switch
        {
            "COVER" or "GALLERY" or "DOCUMENT" => $"{root}/campaigns/{media.CampaignId}",
            "FUNDRAISING_QR" => $"{root}/budget/{media.CampaignId}",
            _ => null
        };
        return new("campaign", media.Kind, media.Id, media.CampaignId, ReplacePath: path);
    }

    private async Task<CampaignMedia> ReadStored(CampaignMedia media, CancellationToken ct)
    {
        if (media.StoragePath is not { } name) return media; // Older rows stored bytes in SQL.
        if (!IsStoredName(name)) throw Missing();
        byte[] content;
        try
        {
            content = await File.ReadAllBytesAsync(Path.Combine(root, name), ct);
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            throw Missing();
        }
        if (name.EndsWith(".dp", StringComparison.Ordinal))
        {
            try
            {
                content = Protector(media, name).Unprotect(content);
            }
            catch (CryptographicException e)
            {
                logger.LogError(e, "Unable to decrypt campaign media {MediaId}", media.Id);
                throw new ApiException(503, "Tệp tạm thời không đọc được.");
            }
        }
        // Keep plaintext out of the tracked EF entity.
        return new CampaignMedia
        {
            Id = media.Id, CampaignId = media.CampaignId, Kind = media.Kind, FileName = media.FileName,
            ContentType = media.ContentType, StoragePath = name, Content = content
        };
    }

    internal void Remove(string? name)
    {
        if (name is null || !IsStoredName(name)) return;
        try { File.Delete(Path.Combine(root, name)); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            logger.LogWarning(e, "Unable to delete a campaign upload {StorageName}", name);
        }
    }

    internal async Task ProtectExisting(CampaignDb db, CancellationToken ct)
    {
        var ids = await db.Media.Where(m => m.StoragePath == null || !m.StoragePath.EndsWith(".dp"))
            .Select(m => m.Id).ToListAsync(ct);
        foreach (var id in ids)
        {
            var media = await db.Media.AsNoTracking().SingleOrDefaultAsync(m => m.Id == id, ct);
            if (media is null || media.StoragePath?.EndsWith(".dp", StringComparison.Ordinal) == true) continue;
            var oldName = media.StoragePath;
            var data = await ReadStored(media, ct);
            var newName = await Write(media, data.Content, ct);
            // Commit the new reference before removing the original. If interrupted or the database
            // cannot confirm the write, retain both copies so the operation cannot lose the file.
            var updated = await db.Media.Where(m => m.Id == id && m.StoragePath == oldName)
                .ExecuteUpdateAsync(values => values.SetProperty(m => m.StoragePath, newName)
                    .SetProperty(m => m.Content, Array.Empty<byte>()), ct);
            if (updated == 1) Remove(oldName);
            else Remove(newName);
        }
        logger.LogInformation("Checked {MediaCount} legacy campaign uploads", ids.Count);
        if (Directory.Exists(root))
        {
            var legacyFiles = Directory.EnumerateFiles(root, "*.bin")
                .Count(path => IsStoredName(Path.GetFileName(path)));
            if (legacyFiles > 0)
                logger.LogWarning("{LegacyFileCount} legacy .bin files remain in the upload directory. Reconcile them with Media.StoragePath before removing any", legacyFiles);
        }
    }

    internal async Task<int> ScanExisting(CampaignDb db, StoredFileScanRun scan, CancellationToken ct)
    {
        var files = from media in db.Media.AsNoTracking()
                    join campaign in db.Campaigns.AsNoTracking() on media.CampaignId equals campaign.Id
                    select new { Media = media, campaign.OrganizationId };
        await foreach (var file in files.AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect(file.Media.Kind, file.Media.Id, async () => (await ReadStored(file.Media, ct)).Content,
                ct, Source(file.Media, file.OrganizationId));
        return scan.Finish();
    }

    private IDataProtector Protector(CampaignMedia media, string name) =>
        protection.CreateProtector("campaign-media-v1", media.CampaignId.ToString("N"), media.Id.ToString("N"), name);

    private static bool IsStoredName(string name) =>
        name.Length > 32 && Guid.TryParseExact(name.AsSpan(0, 32), "N", out _) && name[32..] is ".bin" or ".dp" or ".public.dp";

    private static ApiException Missing() => new(404, "Không tìm thấy tệp.");
}
