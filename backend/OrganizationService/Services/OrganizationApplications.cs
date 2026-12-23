using System.ComponentModel.DataAnnotations;
using System.Linq.Expressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Data;
using OrganizationService.Contracts;
using static OrganizationService.Services.OrganizationPolicy;
using Shared;

namespace OrganizationService.Services;

public sealed class OrganizationApplications(OrganizationDb db, IDataProtectionProvider protection, OrganizationEmailQueue emails,
    OrganizationNotificationQueue notifications, OrganizationFiles files, OrganizationStoredFiles storedFiles)
{
    private readonly IDataProtector protector = protection.CreateProtector(OrganizationStoredFiles.DocumentPurpose);

    public async Task<object> Mine(OrganizationActor actor) => await db.Organizations.AsNoTracking().Where(x => x.ApplicantUserId == actor.UserId)
        .OrderByDescending(x => x.CreatedAt).Select(x => new { x.Id, x.Profile.LegalName, x.Status, x.CreatedAt, x.UpdatedAt }).ToListAsync();

    private sealed record PublicOrganizationProfile(Guid Id, string Name, string Type, string Province, string Mission, string Status);
    private static readonly Expression<Func<Organization, PublicOrganizationProfile>> PublicProfile = x =>
        new PublicOrganizationProfile(x.Id, x.Profile.LegalName, x.Profile.OrganizationType, x.Profile.Province,
            x.Profile.Mission, x.Status == "ACTIVE" ? "ACTIVE" : "PAST");

    private IQueryable<Organization> PublicOrganizations() => db.Organizations.AsNoTracking()
        .Where(x => x.Status == "ACTIVE" || x.Reviews.Any(r => r.Action == "APPROVE"));

    public async Task<object> PublicDirectory(int page, int pageSize, CancellationToken ct)
    {
        var query = PublicOrganizations();
        var items = await query.OrderByDescending(x => x.Status == "ACTIVE").ThenByDescending(x => x.CreatedAt)
            .ThenBy(x => x.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(PublicProfile).ToListAsync(ct);
        return new { totalCount = await query.CountAsync(ct), page, pageSize, items };
    }

    public async Task<object> PublicDetail(Guid id, CancellationToken ct) =>
        await PublicOrganizations().Where(x => x.Id == id).Select(PublicProfile).SingleOrDefaultAsync(ct)
        ?? throw new ApiException(404, "Không tìm thấy tổ chức công khai.");

    public async Task<object> List(int page,
        string search, string status)
    {
        var query = db.Organizations.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(search)) query = query.Where(x => x.Profile.LegalName.Contains(search) || x.Profile.RegistrationNumber.Contains(search));
        if (!string.IsNullOrWhiteSpace(status)) query = query.Where(x => x.Status == status);
        return new { totalCount = await query.CountAsync(), page, pageSize = 20,
            items = await query.OrderByDescending(x => x.SubmittedAt).ThenBy(x => x.Id).Skip((page - 1) * 20).Take(20)
                .Select(x => new { x.Id, x.Profile.LegalName, x.Profile.RegistrationNumber, x.Status, x.SubmittedAt, x.CreatedAt }).ToListAsync() };
    }

    public async Task<object> Detail(OrganizationActor actor, Guid id) => View(await Find(id, actor));

    public async Task Delete(Guid id, CancellationToken cancellationToken)
    {
        var organization = await db.Organizations.SingleOrDefaultAsync(x => x.Id == id, cancellationToken);
        if (organization is null) return;

        db.Organizations.Remove(organization);
        await Save(cancellationToken);
    }

    public async Task<(Guid Id, object Body)> Create(OrganizationActor actor, OrganizationRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        var organization = new Organization { ApplicantUserId = actor.UserId, Profile = request.Profile, RegistrationKey = Key(request.Profile.RegistrationNumber),
            ProtectedIdentityNumber = protector.Protect(request.IdentityNumber.Trim()), Consent = request.Consent };
        Audit(organization, actor.UserId, "CREATED", "");
        db.Organizations.Add(organization);
        await Save(cancellationToken);
        return (organization.Id, View(organization));
    }

    public async Task<object> Update(OrganizationActor actor, Guid id, OrganizationRequest request, CancellationToken cancellationToken)
    {
        var organization = await Find(id, actor);
        EnsureEditable(organization, actor.UserId);
        MatchVersion(organization, request.Version);
        Validate(request);
        organization.Profile = request.Profile;
        organization.RegistrationKey = Key(request.Profile.RegistrationNumber);
        organization.ProtectedIdentityNumber = protector.Protect(request.IdentityNumber.Trim());
        organization.Consent = request.Consent;
        Audit(organization, actor.UserId, "UPDATED", "");
        await Save(cancellationToken);
        return View(organization);
    }

    public async Task<object> Upload(OrganizationActor actor, Guid id, string kind, OrganizationUpload file, string version, CancellationToken cancellationToken)
    {
        var organization = await Find(id, actor);
        EnsureEditable(organization, actor.UserId);
        MatchVersion(organization, version);
        if (!RequiredDocuments.Contains(kind)) throw new ApiException(400, "Loại giấy tờ không hợp lệ.");
        var (bytes, type, extension) = await files.Read(file, false, 5 * 1024 * 1024, cancellationToken);
        var document = organization.Documents.SingleOrDefault(x => x.Kind == kind);
        if (document is null) { document = new OrganizationDocument { Kind = kind, OrganizationId = id }; organization.Documents.Add(document); db.Documents.Add(document); }
        // SQL stores encrypted bytes. No private document is served as a static/public file.
        document.ProtectedContent = protector.Protect(bytes);
        document.FileName = $"{kind.ToLowerInvariant()}{extension}";
        document.ContentType = type; document.Size = bytes.Length; document.UploadedAt = DateTimeOffset.UtcNow;
        Audit(organization, actor.UserId, "DOCUMENT_UPDATED", kind);
        await Save(cancellationToken);
        await storedFiles.Resolve(OrganizationStoredFiles.ApplicationSource(id, document.Id));
        return View(organization);
    }

    public async Task<(byte[] Content, string ContentType, string FileName)> Download(OrganizationActor actor, Guid id, Guid documentId, CancellationToken ct)
    {
        var organization = await Find(id, actor);
        var document = await db.Documents.SingleOrDefaultAsync(x => x.OrganizationId == id && x.Id == documentId)
            ?? throw new ApiException(404, "Không tìm thấy tệp.");
        var source = OrganizationStoredFiles.ApplicationSource(id, document.Id,
            organization.Status == "ACTIVE" ? null : organization.ApplicantUserId);
        return (await storedFiles.Document(document.ProtectedContent, source, ct), document.ContentType, document.FileName);
    }

    public async Task<object> Submit(OrganizationActor actor, Guid id, VersionRequest request, CancellationToken cancellationToken)
    {
        var organization = await Find(id, actor);
        EnsureEditable(organization, actor.UserId);
        MatchVersion(organization, request.Version);
        EnsureReadyToSubmit(organization);
        organization.Status = "PENDING_REVIEW"; organization.SubmittedAt = DateTimeOffset.UtcNow;
        Audit(organization, actor.UserId, "SUBMITTED", "");
        await Save(cancellationToken);
        return View(organization);
    }

    public async Task<object> Review(OrganizationActor actor, Guid id, ReviewRequest request, CancellationToken cancellationToken)
    {
        var organization = await Find(id, actor);
        MatchVersion(organization, request.Version);
        var status = ReviewStatus(organization, actor.UserId, request.Decision, request.Reason);
        if (request.Decision == "APPROVE")
        {
            foreach (var document in organization.Documents)
                await storedFiles.VerifyForApproval(document.ProtectedContent,
                    OrganizationStoredFiles.ApplicationSource(id, document.Id, organization.ApplicantUserId), cancellationToken);
            db.Members.Add(new OrganizationMember { OrganizationId = id, UserId = organization.ApplicantUserId, Role = "OWNER",
                Roles = [new OrganizationMemberRole { Role = "OWNER" }] });
            db.Workspaces.Add(WorkspaceAccess.Initial(organization));
        }
        organization.Status = status;
        Audit(organization, actor.UserId, request.Decision, request.Reason?.Trim() ?? "");
        // Member creation, review history and state transition commit in one transaction.
        await Save(cancellationToken);
        return View(organization);
    }

    private async Task<Organization> Find(Guid id, OrganizationActor actor)
    {
        var organization = await db.Organizations.Include(x => x.Reviews).Include(x => x.Documents).AsSplitQuery().SingleOrDefaultAsync(x => x.Id == id && (actor.IsAdmin || x.ApplicantUserId == actor.UserId))
            ?? throw new ApiException(404, "Không tìm thấy hồ sơ.");
        return organization;
    }
    private void Audit(Organization organization, Guid userId, string action, string reason)
    {
        organization.UpdatedAt = DateTimeOffset.UtcNow;
        var entry = new OrganizationReview { OrganizationId = organization.Id, ActorUserId = userId, Action = action, Reason = reason };
        organization.Reviews.Add(entry);
        db.Add(entry);
        if (action is "SUBMITTED" or "APPROVE" or "REQUEST_CHANGES" or "REJECT")
        {
            emails.Enqueue(organization, entry);
            notifications.Enqueue(organization, entry);
        }
    }
    private async Task Save(CancellationToken cancellationToken)
    {
        try { await db.SaveChangesAsync(cancellationToken); }
        catch (DbUpdateConcurrencyException) { throw new ApiException(409, "Hồ sơ đã được người khác xử lý. Vui lòng tải lại."); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            if (db.ChangeTracker.Entries<OrganizationMember>().Any(x => x.State == EntityState.Added))
                throw new ApiException(409, "Hồ sơ đã được người khác xử lý. Vui lòng tải lại.");
            throw new ApiException(409, "Số đăng ký đã có hồ sơ trên hệ thống.");
        }
    }
    private object View(Organization organization) => new
    {
        organization.Id, organization.Profile, IdentityNumber = OrganizationIdentity.Read(protector, organization.ProtectedIdentityNumber), organization.Status,
        organization.Consent, organization.CreatedAt, organization.UpdatedAt, organization.SubmittedAt, Version = Convert.ToBase64String(organization.Version),
        organization.ApplicantUserId,
        documents = organization.Documents.Select(x => new { x.Id, x.Kind, x.FileName, x.Size, x.UploadedAt }),
        history = organization.Reviews.OrderByDescending(x => x.At).Select(x => new { x.Action, x.Reason, x.At, x.ActorUserId })
    };
}
