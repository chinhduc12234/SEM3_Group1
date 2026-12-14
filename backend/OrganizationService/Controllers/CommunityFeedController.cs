using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using OrganizationService.Contracts;
using OrganizationService.Data;
using OrganizationService.Services;
using Shared;

namespace OrganizationService.Controllers;

[ApiController, Authorize, EnableRateLimiting("organization")]
[Route("api/organizations/feed")]
public sealed class CommunityFeedController(OrganizationDb db, WorkspaceAccess access, IdentityDirectory identity, OrganizationFiles files) : ControllerBase
{
    private const int PageSize = 12;
    private const int MaxPhotos = 4;
    private IQueryable<CommunityPost> Published => db.CommunityPosts.Where(x => x.Organization.Status == "ACTIVE");

    [AllowAnonymous, HttpGet]
    public async Task<IActionResult> List([FromQuery, Range(1, 100000)] int page = 1,
        [FromQuery] bool following = false, [FromQuery] Guid? organizationId = null, CancellationToken ct = default)
    {
        Guid? viewer = User.Identity?.IsAuthenticated == true ? OrganizationActor.From(User).UserId : null;
        var followed = db.CommunityFollows.Where(x => x.UserId == viewer);
        var posts = following
            ? Published.Where(x => followed.Any(f => f.OrganizationId == x.OrganizationId))
            : Published;
        if (organizationId is Guid id) posts = posts.Where(x => x.OrganizationId == id);
        var items = await posts.AsNoTracking().OrderByDescending(x => x.PublishedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * PageSize).Take(PageSize + 1)
            .Select(x => new
            {
                x.Id, x.OrganizationId,
                organizationName = db.Workspaces.Where(w => w.OrganizationId == x.OrganizationId && w.DisplayName != "")
                    .Select(w => w.DisplayName).FirstOrDefault() ?? x.Organization.Profile.LegalName,
                x.Body, x.PublishedAt, hasImage = x.ImageType != null,
                imageCount = (x.ImageType != null ? 1 : 0) + x.AdditionalImages.Count,
                following = followed.Any(f => f.OrganizationId == x.OrganizationId),
                likeCount = x.Likes.Count, commentCount = x.Comments.Count,
                liked = viewer.HasValue && x.Likes.Any(like => like.UserId == viewer.Value)
            }).ToListAsync(ct);
        return Ok(new { items = items.Take(PageSize), hasMore = items.Count > PageSize });
    }

    [HttpPost("~/api/organizations/{organizationId:guid}/workspace/feed"), RequestSizeLimit(21 * 1024 * 1024)]
    public async Task<IActionResult> Publish(Guid organizationId, [FromForm, Required, StringLength(3000)] string body,
        [FromForm] IFormFile? image, [FromForm] List<IFormFile>? images, CancellationToken ct)
    {
        await access.Require(organizationId, OrganizationActor.From(User), false, "CAMPAIGN_MANAGER");
        var post = new CommunityPost { OrganizationId = organizationId, Body = ReadBody(body) };
        var photos = image is null ? (images ?? []) : new[] { image }.Concat(images ?? []).ToList();
        if (photos.Count > MaxPhotos) throw new ApiException(400, "Mỗi bài viết có tối đa 4 ảnh.");
        for (var position = 0; position < photos.Count; position++)
        {
            var photo = photos[position];
            var file = new OrganizationUpload(photo.FileName, photo.Length, photo.OpenReadStream);
            var (bytes, contentType, _) = await files.Read(file, true, 5 * 1024 * 1024, ct);
            if (position == 0)
            {
                post.Image = bytes;
                post.ImageType = contentType;
            }
            else
            {
                post.AdditionalImages.Add(new CommunityPostImage
                    { Position = position, Bytes = bytes, ContentType = contentType });
            }
        }
        db.CommunityPosts.Add(post);
        await db.SaveChangesAsync(ct);
        return StatusCode(201, new { post.Id, post.PublishedAt });
    }

    [AllowAnonymous, HttpGet("{postId:guid}/image")]
    public async Task<IActionResult> Image(Guid postId, CancellationToken ct)
    {
        var image = await Published.Where(x => x.Id == postId && x.ImageType != null)
            .Select(x => new { x.Image, x.ImageType }).SingleOrDefaultAsync(ct);
        return image?.Image is { } bytes ? File(bytes, image.ImageType!) : NotFound();
    }

    [AllowAnonymous, HttpGet("{postId:guid}/image/{position:int:min(1):max(3)}")]
    public async Task<IActionResult> AdditionalImage(Guid postId, int position, CancellationToken ct)
    {
        var image = await Published.Where(x => x.Id == postId).SelectMany(x => x.AdditionalImages)
            .Where(x => x.Position == position).SingleOrDefaultAsync(ct);
        return image is null ? NotFound() : File(image.Bytes, image.ContentType);
    }

    [HttpPut("following/{organizationId:guid}"), HttpDelete("following/{organizationId:guid}")]
    public async Task<IActionResult> Follow(Guid organizationId, CancellationToken ct)
    {
        var userId = OrganizationActor.From(User).UserId;
        var matches = db.CommunityFollows.Where(x => x.OrganizationId == organizationId && x.UserId == userId);
        var following = HttpMethods.IsPut(Request.Method);
        if (!following)
            await matches.ExecuteDeleteAsync(ct);
        else
        {
            if (!await db.Organizations.AnyAsync(x => x.Id == organizationId && x.Status == "ACTIVE", ct))
                throw new ApiException(404, "Không tìm thấy tổ chức.");
            if (!await matches.AnyAsync(ct))
            {
                db.CommunityFollows.Add(new CommunityFollow { OrganizationId = organizationId, UserId = userId });
                try { await db.SaveChangesAsync(ct); }
                catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
                {
                    // A concurrent request followed this organization first.
                }
            }
        }
        return Ok(new { following });
    }

    [HttpPut("{postId:guid}/like"), HttpDelete("{postId:guid}/like")]
    public async Task<IActionResult> Like(Guid postId, CancellationToken ct)
    {
        await RequirePost(postId, ct);
        var userId = OrganizationActor.From(User).UserId;
        var matches = db.CommunityLikes.Where(x => x.PostId == postId && x.UserId == userId);
        var liked = HttpMethods.IsPut(Request.Method);
        if (!liked)
            await matches.ExecuteDeleteAsync(ct);
        else if (!await matches.AnyAsync(ct))
        {
            db.CommunityLikes.Add(new CommunityLike { PostId = postId, UserId = userId });
            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
            {
                // A concurrent request added this user's reaction first.
            }
        }
        return Ok(new { liked, likeCount = await db.CommunityLikes.CountAsync(x => x.PostId == postId, ct) });
    }

    [AllowAnonymous, HttpGet("{postId:guid}/comments")]
    public async Task<IActionResult> Comments(Guid postId, [FromQuery, Range(1, 100000)] int page = 1,
        CancellationToken ct = default)
    {
        await RequirePost(postId, ct);
        var items = await db.CommunityComments.AsNoTracking().Where(x => x.PostId == postId)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * PageSize).Take(PageSize + 1)
            .Select(x => new { x.Id, x.AuthorName, x.Body, x.CreatedAt }).ToListAsync(ct);
        return Ok(new { items = items.Take(PageSize), hasMore = items.Count > PageSize });
    }

    public sealed record CommentRequest([Required, StringLength(600)] string Body);

    [HttpPost("{postId:guid}/comments"), RequestSizeLimit(8192)]
    public async Task<IActionResult> Comment(Guid postId, CommentRequest request, CancellationToken ct)
    {
        var body = ReadBody(request.Body);
        await RequirePost(postId, ct);
        var userId = OrganizationActor.From(User).UserId;
        var accounts = await identity.Read([userId], ct);
        if (!accounts.TryGetValue(userId, out var account) || !account.IsActive) return Forbid();
        var comment = new CommunityComment { PostId = postId, Body = body, AuthorName = account.FullName };
        db.CommunityComments.Add(comment);
        await db.SaveChangesAsync(ct);
        return StatusCode(201, new { comment.Id, comment.AuthorName, comment.Body, comment.CreatedAt });
    }

    private async Task RequirePost(Guid postId, CancellationToken ct)
    {
        if (!await Published.AnyAsync(x => x.Id == postId, ct))
            throw new ApiException(404, "Không tìm thấy bài viết.");
    }

    private static string ReadBody(string body) => string.IsNullOrWhiteSpace(body)
        ? throw new ApiException(400, "Vui lòng nhập nội dung.")
        : body.Trim();
}
