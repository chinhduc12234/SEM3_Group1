using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public static class CampaignCatalog
{
    public const string CauseKind = CampaignCatalogItem.CauseKind;
    public const string VolunteerKind = CampaignCatalogItem.VolunteerKind;
    public const string BudgetKind = CampaignCatalogItem.BudgetKind;

    public static Task<CampaignCatalogItem[]> Read(CampaignDb db, string kind, CancellationToken ct) =>
        Query(db, kind).OrderBy(x => x.Name).ThenBy(x => x.Code).ToArrayAsync(ct);

    public static IQueryable<CampaignCatalogItem> Query(CampaignDb db, string kind)
    {
        if (kind is not (CauseKind or VolunteerKind or BudgetKind))
            throw new ApiException(404, "Không tìm thấy danh mục.");
        return db.CatalogItems.AsNoTracking().Where(x => x.Kind == kind);
    }
}
