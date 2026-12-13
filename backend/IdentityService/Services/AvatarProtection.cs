using System.Security.Cryptography;
using IdentityService.Data;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace IdentityService.Services;

public sealed class AvatarProtection(IDataProtectionProvider protection, ILogger<AvatarProtection> logger)
{
    internal static FileIncidentSource Source(Guid userId) => new("identity", "avatar", userId, userId, userId, "/account");
    internal byte[] Protect(Guid userId, byte[] content) => Protector(userId).Protect(content);

    internal byte[] Read(AccountAvatar avatar)
    {
        if (!avatar.IsProtected) return avatar.Content;
        try { return Protector(avatar.UserId).Unprotect(avatar.Content); }
        catch (CryptographicException error)
        {
            logger.LogError(error, "Unable to decrypt account avatar {UserId}", avatar.UserId);
            throw new ApiException(503, "Ảnh đại diện tạm thời không đọc được.");
        }
    }

    internal async Task ProtectExisting(IdentityDb db, CancellationToken ct)
    {
        var ids = await db.AccountAvatars.Where(avatar => !avatar.IsProtected).Select(avatar => avatar.UserId).ToListAsync(ct);
        foreach (var id in ids)
        {
            var legacy = db.AccountAvatars.Where(avatar => avatar.UserId == id && !avatar.IsProtected);
            var content = await legacy.Select(avatar => avatar.Content).SingleOrDefaultAsync(ct);
            if (content is null) continue;
            var encrypted = Protect(id, content);
            await legacy.ExecuteUpdateAsync(values => values.SetProperty(avatar => avatar.Content, encrypted)
                .SetProperty(avatar => avatar.IsProtected, true), ct);
        }
        logger.LogInformation("Checked {AvatarCount} legacy avatars", ids.Count);
    }

    private IDataProtector Protector(Guid userId) => protection.CreateProtector("account-avatar-v1", userId.ToString("N"));

    internal async Task<int> ScanExisting(IdentityDb db, StoredFileScanRun scan, CancellationToken ct)
    {
        await foreach (var avatar in db.AccountAvatars.AsNoTracking().AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect("avatar", avatar.UserId, () => ValueTask.FromResult(Read(avatar)), ct, Source(avatar.UserId));
        return scan.Finish();
    }
}
