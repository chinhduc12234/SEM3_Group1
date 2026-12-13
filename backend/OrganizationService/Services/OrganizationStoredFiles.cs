using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Data;
using Shared;

namespace OrganizationService.Services;

public sealed class OrganizationStoredFiles(OrganizationDb db, IDataProtectionProvider protection, PersonnelProfiles personnel,
    StoredFileScreening screening, StoredFileScanRun scan, FileIncidents incidents)
{
    internal const string DocumentPurpose = "GiveAid.Organization.PrivateDocuments.v1";
    internal const string WorkspacePurpose = "GiveAid.Organization.WorkspaceMedia.v1";
    internal const string LegalChangePurpose = "GiveAid.Organization.LegalChange.v1";
    private readonly IDataProtector documents = protection.CreateProtector(DocumentPurpose);
    private readonly IDataProtector workspace = protection.CreateProtector(WorkspacePurpose);
    private readonly IDataProtector changes = protection.CreateProtector(LegalChangePurpose);

    internal static FileIncidentSource ApplicationSource(Guid organizationId, Guid documentId, Guid? recipient = null) =>
        new("organization", "application-document", documentId, organizationId, recipient,
            recipient is null ? $"/organizations/{organizationId}/manage/legal" : $"/organizations/{organizationId}");

    internal static FileIncidentSource LegalChangeSource(Guid organizationId, Guid documentId, Guid recipient) =>
        new("organization", "legal-change-document", documentId, organizationId, recipient,
            $"/organizations/{organizationId}/manage/legal");

    internal static FileIncidentSource WorkspaceSource(Guid organizationId, string kind) =>
        new("organization", $"workspace-{kind}", organizationId, organizationId, ReplacePath: $"/organizations/{organizationId}/manage/profile");

    internal Task<byte[]> Document(byte[] encrypted, FileIncidentSource source, CancellationToken ct) => Read(documents, encrypted, source, ct);
    internal Task<byte[]> WorkspaceImage(byte[] encrypted, FileIncidentSource source, CancellationToken ct) => Read(workspace, encrypted, source, ct);
    internal async Task<int> VerifyForApproval(byte[] encrypted, FileIncidentSource source, CancellationToken ct)
    {
        var bytes = documents.Unprotect(encrypted);
        if (!await screening.IsAllowed(bytes, ct, source: source))
            throw new ApiException(403, "Hồ sơ có tệp bị chặn. Hãy yêu cầu nộp tệp thay thế trước khi duyệt.");
        return bytes.Length;
    }

    internal Task Resolve(FileIncidentSource source) => incidents.Resolve(source, CancellationToken.None);

    private async Task<byte[]> Read(IDataProtector protector, byte[] encrypted, FileIncidentSource source, CancellationToken ct)
    {
        var bytes = protector.Unprotect(encrypted);
        await screening.EnsureAllowed(bytes, ct, source);
        return bytes;
    }

    internal async Task<int> ScanExisting(CancellationToken ct)
    {
        var applications = from doc in db.Documents
                           join org in db.Organizations on doc.OrganizationId equals org.Id
                           select new { doc.Id, doc.OrganizationId, doc.ProtectedContent, org.Status, org.ApplicantUserId };
        await foreach (var doc in applications.AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect("application-document", doc.Id, () => ValueTask.FromResult(documents.Unprotect(doc.ProtectedContent)), ct,
                ApplicationSource(doc.OrganizationId, doc.Id, doc.Status == "ACTIVE" ? null : doc.ApplicantUserId));
        var changeFiles = from doc in db.Set<LegalChangeDocument>()
                          join change in db.LegalChanges on doc.LegalChangeId equals change.Id
                          select new { doc.Id, doc.ProtectedContent, change.OrganizationId, change.RequestedBy };
        await foreach (var doc in changeFiles.AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect("legal-change-document", doc.Id, () => ValueTask.FromResult(documents.Unprotect(doc.ProtectedContent)), ct,
                LegalChangeSource(doc.OrganizationId, doc.Id, doc.RequestedBy));

        var images = db.Workspaces.Where(x => x.ProtectedLogo != null)
            .Select(x => new { x.OrganizationId, Data = x.ProtectedLogo!, Kind = "logo" })
            .Concat(db.Workspaces.Where(x => x.ProtectedCover != null).Select(x => new { x.OrganizationId, Data = x.ProtectedCover!, Kind = "cover" }));
        await foreach (var image in images.AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect("workspace-image", image.OrganizationId, () => ValueTask.FromResult(workspace.Unprotect(image.Data)), ct,
                WorkspaceSource(image.OrganizationId, image.Kind));

        var photos = db.Members.Where(x => x.ProtectedPersonnelPhoto != null)
            .Select(x => new { x.Id, x.OrganizationId, Data = x.ProtectedPersonnelPhoto! })
            .Concat(db.Invitations.Where(x => x.ProtectedPersonnelPhoto != null)
                .Select(x => new { x.Id, x.OrganizationId, Data = x.ProtectedPersonnelPhoto! }));
        await foreach (var photo in photos.AsAsyncEnumerable().WithCancellation(ct))
            await scan.Inspect("personnel-photo", photo.Id,
                () => ValueTask.FromResult(PersonnelProfiles.PhotoBytes(personnel.UnprotectPhoto(photo.OrganizationId, photo.Data))), ct,
                PersonnelProfiles.PhotoSource(photo.OrganizationId, photo.Id));

        var archives = db.LegalChanges.Where(x => x.ProtectedPreviousDossier != null)
            .Select(x => new { x.Id, Data = x.ProtectedPreviousDossier! });
        await foreach (var archive in archives.AsAsyncEnumerable().WithCancellation(ct))
        {
            byte[][] files;
            try
            {
                using var dossier = JsonDocument.Parse(changes.Unprotect(archive.Data));
                files = dossier.RootElement.GetProperty("documents").EnumerateArray()
                    .Select(x => x.GetProperty("protectedContent").GetBytesFromBase64()).ToArray();
            }
            catch (Exception e) when (e is CryptographicException or JsonException or FormatException or KeyNotFoundException or InvalidOperationException)
            {
                scan.Unreadable("archived-dossier", archive.Id);
                continue;
            }
            foreach (var file in files)
                await scan.Inspect("archived-document", archive.Id, () => ValueTask.FromResult(documents.Unprotect(file)), ct,
                    new("organization", "archived-document", archive.Id));
        }
        return scan.Finish();
    }
}
