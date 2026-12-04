using System.ComponentModel.DataAnnotations;
using CampaignService.Data;
using CampaignService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Controllers;

[ApiController, Authorize(Roles = "ADMIN"), Route("api/campaigns/catalogs"), EnableRateLimiting("organization")]
public sealed class CampaignCatalogController(CampaignDb db) : ControllerBase
{
    [AllowAnonymous, HttpGet("causes")]
    public async Task<object> Causes(CancellationToken ct) => new
    {
        items = (await CampaignCatalog.Read(db, CampaignCatalog.CauseKind, ct))
            .Select(x => new { x.Code, x.Name, x.IsActive })
    };

    [HttpGet("{kind}/entries")]
    public async Task<object> List(string kind, [FromQuery, StringLength(120)] string? search,
        [FromQuery] string status = "all", [FromQuery, Range(1, 100000)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 10, CancellationToken ct = default)
    {
        var query = CampaignCatalog.Query(db, kind);
        query = status switch
        {
            "active" => query.Where(x => x.IsActive),
            "archived" => query.Where(x => !x.IsActive),
            "all" => query,
            _ => throw new ApiException(400, "Trạng thái lọc không hợp lệ.")
        };
        if (search?.Trim() is { Length: > 0 } term)
            query = query.Where(x => x.Code.Contains(term) ||
                EF.Functions.Collate(x.Name, "Latin1_General_100_CI_AI").Contains(term));

        var totalCount = await query.CountAsync(ct);
        var items = await query.OrderBy(x => x.Name).ThenBy(x => x.Code)
            .Skip((page - 1) * pageSize).Take(pageSize).ToArrayAsync(ct);
        return new { items = items.Select(View), totalCount, page, pageSize };
    }

    [HttpGet("{kind}/entries/{code}")]
    public async Task<CatalogEntry> Get(string kind, string code, CancellationToken ct) =>
        View(await CampaignCatalog.Query(db, kind).SingleOrDefaultAsync(x => x.Code == code, ct)
            ?? throw Missing());

    [HttpPost("{kind}/entries")]
    public async Task<ActionResult<CatalogEntry>> Create(string kind, CreateCatalogEntry request, CancellationToken ct)
    {
        var code = request.Code.Trim().ToUpperInvariant();
        if (await CampaignCatalog.Query(db, kind).AnyAsync(x => x.Code == code, ct))
            throw Duplicate();
        var entry = new CampaignCatalogItem { Kind = kind, Code = code, Name = Name(kind, request.Name) };
        db.CatalogItems.Add(entry);
        await Save(ct);
        return CreatedAtAction(nameof(Get), new { kind, code }, View(entry));
    }

    [HttpPut("{kind}/entries/{code}")]
    public async Task<CatalogEntry> Update(string kind, string code, UpdateCatalogEntry request, CancellationToken ct)
    {
        var entry = await Find(kind, code, request.Version, ct);
        entry.Name = Name(kind, request.Name);
        await Save(ct);
        return View(entry);
    }

    [HttpDelete("{kind}/entries/{code}")]
    public async Task<CatalogEntry> Archive(string kind, string code, [FromQuery] string version, CancellationToken ct)
    {
        var entry = await Find(kind, code, version, ct);
        entry.IsActive = false;
        await Save(ct);
        return View(entry);
    }

    [HttpPost("{kind}/entries/{code}/restore")]
    public async Task<CatalogEntry> Restore(string kind, string code, CatalogVersion request, CancellationToken ct)
    {
        var entry = await Find(kind, code, request.Version, ct);
        entry.IsActive = true;
        await Save(ct);
        return View(entry);
    }

    private async Task<CampaignCatalogItem> Find(string kind, string code, string? version, CancellationToken ct)
    {
        var entry = await CampaignCatalog.Query(db, kind).AsTracking().SingleOrDefaultAsync(x => x.Code == code, ct)
            ?? throw Missing();
        if (!string.Equals(Convert.ToBase64String(entry.Version), version, StringComparison.Ordinal)) throw Stale();
        return entry;
    }

    private async Task Save(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw Stale(); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 }) { throw Duplicate(); }
    }

    private static string Name(string kind, string value)
    {
        var name = value.Trim();
        if (name.Length == 0) throw new ApiException(400, "Hãy nhập tên danh mục.");
        if (kind == CampaignCatalog.UnitKind && name.Length > CampaignCatalogItem.UnitNameMaxLength)
            throw new ApiException(400, "Tên đơn vị tính chỉ được tối đa 40 ký tự.");
        return name;
    }

    private static CatalogEntry View(CampaignCatalogItem x) =>
        new(x.Code, x.Name, x.IsActive, Convert.ToBase64String(x.Version));

    private static ApiException Missing() => new(404, "Không tìm thấy mục này.");
    private static ApiException Duplicate() => new(409, "Mã này đã tồn tại. Bạn có thể tìm lại trong mục ngừng sử dụng.");
    private static ApiException Stale() => new(409, "Mục này vừa thay đổi. Hãy tải lại và thử lại.");
}

public sealed record CatalogEntry(string Code, string Name, bool IsActive, string Version);
public sealed record CreateCatalogEntry(
    [Required, RegularExpression("^[A-Za-z][A-Za-z0-9_]{0,39}$")] string Code,
    [Required, StringLength(120)] string Name);
public sealed record UpdateCatalogEntry([Required, StringLength(120)] string Name, [Required] string Version);
public sealed record CatalogVersion([Required] string Version);
