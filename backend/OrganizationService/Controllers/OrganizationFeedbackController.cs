using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Contracts;
using OrganizationService.Data;
using OrganizationService.Services;
using Shared;

namespace OrganizationService.Controllers;

public sealed record SubmitFeedback(Guid RequestId, [RegularExpression("^(SERVICE|VOLUNTEERING|DONATION|CONDUCT|OTHER)$")] string Category,
    [StringLength(150, MinimumLength = 5)] string Subject, [StringLength(2500, MinimumLength = 15)] string Description);
public sealed record AssignFeedback([Required] string Version, Guid UserId,
    [RegularExpression("^(SERVICE|VOLUNTEERING|DONATION|CONDUCT|OTHER)$")] string Category);
public sealed record ResolveFeedback([Required] string Version, [StringLength(2000, MinimumLength = 10)] string Resolution);
public sealed record FeedbackView(Guid Id, string Category, string Subject, string Description, string State, string? Resolution,
    Guid? AssignedTo, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, string Version);

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/{id:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class OrganizationFeedbackController(OrganizationDb db, WorkspaceAccess access, IdentityDirectory directory) : ControllerBase
{
    private OrganizationActor Actor => OrganizationActor.From(User);
    private const int PageSize = 15;

    [HttpPost("feedback")]
    public async Task<IActionResult> Submit(Guid id, SubmitFeedback request, CancellationToken ct)
    {
        var actor = Actor.UserId;
        if (request.RequestId == Guid.Empty || request.Subject.Trim().Length < 5 || request.Description.Trim().Length < 15)
            throw new ApiException(400, "Nhập tiêu đề và nội dung phản hồi đầy đủ.");
        if (!await db.Organizations.AnyAsync(row => row.Id == id && row.Status == "ACTIVE", ct))
            throw new ApiException(404, "Không tìm thấy tổ chức đang hoạt động.");
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), $"GiveAid.Feedback.{actor:N}");
        if (!await gate.Acquire(ct)) throw new ApiException(503, "Đang tiếp nhận phản hồi. Vui lòng thử lại.");
        var existing = await db.Feedback.AsNoTracking().SingleOrDefaultAsync(row =>
            row.OrganizationId == id && row.ReporterId == actor && row.RequestId == request.RequestId, ct);
        if (existing is not null)
        {
            if (existing.Subject != request.Subject.Trim() || existing.Description != request.Description.Trim() ||
                (existing.SubmittedCategory ?? existing.Category) != request.Category)
                throw new ApiException(409, "Mã gửi đã được sử dụng.");
            return Ok(View(existing, false));
        }
        var since = DateTimeOffset.UtcNow.AddMinutes(-10);
        if (await db.Feedback.CountAsync(row => row.ReporterId == actor && row.CreatedAt >= since, ct) >= 6)
            throw new ApiException(429, "Bạn đã gửi nhiều phản hồi. Vui lòng thử lại sau.");
        var entry = new OrganizationFeedback
        {
            OrganizationId = id, ReporterId = actor, RequestId = request.RequestId, Category = request.Category,
            SubmittedCategory = request.Category,
            Subject = request.Subject.Trim(), Description = request.Description.Trim()
        };
        db.Feedback.Add(entry);
        access.Audit(id, actor, "FEEDBACK_SUBMITTED", new { FeedbackId = entry.Id, entry.Category });
        await access.Save(ct);
        return StatusCode(201, View(entry, false));
    }

    [HttpGet("feedback/mine")]
    public Task<object> Mine(Guid id, [Range(1, 10000)] int page = 1, CancellationToken ct = default) =>
        List(db.Feedback.AsNoTracking().Where(row => row.OrganizationId == id && row.ReporterId == Actor.UserId), page, false, ct);

    [HttpGet("workspace/feedback")]
    public async Task<object> Queue(Guid id, [RegularExpression("^(NEW|IN_PROGRESS|RESOLVED)$")] string? state,
        [Range(1, 10000)] int page = 1, CancellationToken ct = default)
    {
        var owner = await RequireStaff(id, ct);
        var query = db.Feedback.AsNoTracking().Where(row => row.OrganizationId == id &&
            (owner || row.AssignedTo == Actor.UserId) && (state == null || row.State == state));
        return await List(query, page, true, ct);
    }

    [HttpGet("workspace/feedback/assignees")]
    public async Task<object> Assignees(Guid id, CancellationToken ct)
    {
        await access.Require(id, Actor, false, "OWNER");
        var members = await PotentialAssignees(id).Select(row => new { UserId = row.UserId!.Value, row.PersonnelName }).ToArrayAsync(ct);
        var names = await directory.Read(members.Select(row => row.UserId), ct);
        return members.Where(row => names.TryGetValue(row.UserId, out var account) && account.IsActive)
            .Select(row => new { row.UserId, name = row.PersonnelName ?? names[row.UserId].FullName }).ToArray();
    }

    [HttpPut("workspace/feedback/{feedbackId:guid}/assign")]
    public async Task<FeedbackView> Assign(Guid id, Guid feedbackId, AssignFeedback request, CancellationToken ct)
    {
        var actor = Actor;
        await access.Require(id, actor, false, "OWNER");
        var row = await Find(id, feedbackId, ct);
        WorkspaceAccess.Match(row.Version, request.Version);
        if (row.State == "RESOLVED") throw new ApiException(409, "Phản hồi đã được xử lý.");
        if (!await PotentialAssignees(id).AnyAsync(member => member.UserId == request.UserId, ct) ||
            !(await directory.Read([request.UserId], ct)).TryGetValue(request.UserId, out var user) || !user.IsActive)
            throw new ApiException(400, "Chọn người phụ trách đang hoạt động trong tổ chức.");
        var previous = row.AssignedTo;
        row.AssignedTo = request.UserId;
        row.Category = request.Category;
        row.State = "IN_PROGRESS";
        row.UpdatedAt = DateTimeOffset.UtcNow;
        access.Audit(id, actor.UserId, "FEEDBACK_ASSIGNED", new { FeedbackId = row.Id, Previous = previous, row.AssignedTo, row.Category });
        await access.Save(ct);
        return View(row, true);
    }

    [HttpPut("workspace/feedback/{feedbackId:guid}/resolve")]
    public async Task<FeedbackView> Resolve(Guid id, Guid feedbackId, ResolveFeedback request, CancellationToken ct)
    {
        var owner = await RequireStaff(id, ct);
        var actor = Actor.UserId;
        var row = await Find(id, feedbackId, ct);
        if (!owner && row.AssignedTo != actor) throw new ApiException(404, "Không tìm thấy phản hồi.");
        WorkspaceAccess.Match(row.Version, request.Version);
        if (row.State != "IN_PROGRESS") throw new ApiException(409, "Hãy phân công phản hồi trước khi ghi nhận kết quả.");
        if (request.Resolution.Trim().Length < 10) throw new ApiException(400, "Nhập kết quả từ 10 ký tự trở lên.");
        row.State = "RESOLVED";
        row.Resolution = request.Resolution.Trim();
        row.UpdatedAt = DateTimeOffset.UtcNow;
        access.Audit(id, actor, "FEEDBACK_RESOLVED", new { FeedbackId = row.Id });
        await access.Save(ct);
        return View(row, true);
    }

    private async Task<bool> RequireStaff(Guid id, CancellationToken ct)
    {
        var actor = Actor;
        await access.Require(id, actor, false, "OWNER", "ORGANIZATION_MANAGER");
        return await db.Members.AnyAsync(row => row.OrganizationId == id && row.UserId == actor.UserId &&
            row.IsActive && row.Role == "OWNER", ct);
    }

    private IQueryable<OrganizationMember> PotentialAssignees(Guid id) => db.Members.AsNoTracking().Where(row =>
        row.OrganizationId == id && row.IsActive && row.UserId.HasValue && (row.Role == "OWNER" ||
            row.Roles.Any(role => role.Role == "ORGANIZATION_MANAGER")));

    private async Task<OrganizationFeedback> Find(Guid id, Guid feedbackId, CancellationToken ct) =>
        await db.Feedback.SingleOrDefaultAsync(row => row.Id == feedbackId && row.OrganizationId == id, ct)
            ?? throw new ApiException(404, "Không tìm thấy phản hồi.");

    private static async Task<object> List(IQueryable<OrganizationFeedback> query, int page, bool internalView, CancellationToken ct)
    {
        var rows = await query.OrderByDescending(row => row.UpdatedAt).ThenBy(row => row.Id)
            .Skip((page - 1) * PageSize).Take(PageSize).ToArrayAsync(ct);
        return new { items = rows.Select(row => View(row, internalView)), totalCount = await query.CountAsync(ct), page, pageSize = PageSize };
    }

    private static FeedbackView View(OrganizationFeedback row, bool internalView) => new(row.Id, row.Category, row.Subject,
        row.Description, row.State, row.Resolution, internalView ? row.AssignedTo : null, row.CreatedAt, row.UpdatedAt,
        internalView ? Convert.ToBase64String(row.Version) : "");
}
