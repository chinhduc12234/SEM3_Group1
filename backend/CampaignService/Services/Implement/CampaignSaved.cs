using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<object> Saved(Guid actor, int page, CancellationToken ct)
    {
        const int pageSize = 20;
        var query = db.SavedCampaigns.AsNoTracking().Where(x => x.UserId == actor && x.Campaign.Status == "PUBLISHED");
        var totalCount = await query.CountAsync(ct);
        var items = await query.OrderByDescending(x => x.SavedAt).ThenBy(x => x.CampaignId)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(x => new
            {
                x.Campaign.Id, x.Campaign.Title, x.Campaign.CampaignType, x.Campaign.Location,
                x.Campaign.StartDate, x.Campaign.EndDate, x.SavedAt
            }).ToArrayAsync(ct);
        return new { items, totalCount, page, pageSize };
    }

    public Task<bool> IsSaved(Guid actor, Guid id, CancellationToken ct) =>
        db.SavedCampaigns.AnyAsync(x => x.UserId == actor && x.CampaignId == id && x.Campaign.Status == "PUBLISHED", ct);

    public async Task SaveCampaign(Guid actor, Guid id, CancellationToken ct)
    {
        if (!await repository.Query.AnyAsync(x => x.Id == id && x.Status == "PUBLISHED", ct))
            throw new ApiException(404, "Không tìm thấy chiến dịch công khai.");

        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO SavedCampaigns (UserId, CampaignId, SavedAt)
            SELECT {actor}, {id}, {DateTimeOffset.UtcNow}
            WHERE NOT EXISTS (
                SELECT 1 FROM SavedCampaigns WITH (UPDLOCK, HOLDLOCK) WHERE UserId = {actor} AND CampaignId = {id}
            )
            """, ct);
    }

    public async Task RemoveSavedCampaign(Guid actor, Guid id, CancellationToken ct) =>
        await db.SavedCampaigns.Where(x => x.UserId == actor && x.CampaignId == id).ExecuteDeleteAsync(ct);
}
