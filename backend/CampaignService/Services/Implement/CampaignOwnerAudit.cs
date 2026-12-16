using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<OwnerAuditSource> OwnerAudit(Guid org, OwnerAuditFilter filter, CancellationToken ct)
    {
        var (start, end) = filter.Period.Bounds();
        var scope = repository.Query.AsNoTracking().Where(row => row.OrganizationId == org &&
            (!filter.CampaignId.HasValue || row.Id == filter.CampaignId));
        var query = scope.SelectMany(campaign => campaign.Reviews.Where(review => review.CreatedAt >= start &&
            review.CreatedAt < end && (!filter.ActorId.HasValue || review.ActorId == filter.ActorId) &&
            (filter.Action == null || review.Action == filter.Action) &&
            (filter.Search == null || review.Action.Contains(filter.Search) || campaign.Title.Contains(filter.Search))),
            (campaign, review) => new { review.Id, review.ActorId, CampaignId = campaign.Id, campaign.Title, review.Action, review.CreatedAt });
        var entries = await query.OrderByDescending(row => row.CreatedAt).ThenBy(row => row.Id.ToString()).Take(filter.Limit)
            .Select(row => new OwnerAuditEntry(row.Id, row.ActorId, row.CampaignId, row.Title, row.Action, row.CreatedAt)).ToArrayAsync(ct);
        return new(entries, await query.CountAsync(ct));
    }
}
