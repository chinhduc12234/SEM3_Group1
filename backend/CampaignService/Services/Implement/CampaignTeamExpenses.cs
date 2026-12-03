using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string TeamExpenseAudit = "TEAM_EXPENSE";
    private const string TeamExpenseMedia = "TEAM_EXPENSE_PROOF";

    public async Task<TeamExpensesView> TeamExpenses(Guid id, Guid? teamId, Guid? activityId, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var review = CanReviewTeamExpense(campaign, actor, permission);
        bool canSubmit = false;
        var rows = ReadTeamExpenses(campaign);
        if (teamId is Guid team && activityId is Guid activity)
        {
            await RequireTeamExpenseAccess(id, team, activity, actor, false, ct);
            var (lane, _, plannedActivity) = RequireTeamActivity(campaign, team, activity);
            canSubmit = TeamWritesOpen(campaign) && OwnsTeamActivity(lane, plannedActivity, actor) &&
                !ActivityCancelled(campaign, activity) &&
                ReadTeamExecutionStates(campaign).GetValueOrDefault((team, activity))?.Status != "CANCELLED";
            rows = rows.Where(item => item.TeamId == team && item.ActivityId == activity);
        }
        else if (teamId.HasValue || activityId.HasValue || !review) throw new ApiException(403, "Bạn không có quyền xem báo cáo chi phí này.");
        return new(Convert.ToBase64String(campaign.Version), canSubmit, review && !OperationalWritesClosed(campaign), rows.ToArray());
    }

    public async Task<TeamExpense> SubmitTeamExpense(Guid id, Guid teamId, Guid activityId, Guid requestId, string version,
        string purpose, decimal amount, IFormFile file, Guid actor, CancellationToken ct)
    {
        var campaign = await RequireTeamExpenseAccess(id, teamId, activityId, actor, true, ct);
        EnsureOperationalWritesOpen(campaign);
        purpose = purpose.Trim();
        if (requestId == Guid.Empty || purpose.Length is < 5 or > 1000 || amount <= 0 || amount > 1_000_000_000_000 ||
            decimal.Truncate(amount) != amount || file.Length is < 8 or > 5 * 1024 * 1024)
            throw new ApiException(400, "Nhập số tiền VND, nội dung chi và tệp minh chứng tối đa 5 MB.");
        if (ReadTeamExpenses(campaign).FirstOrDefault(row => row.Id == requestId) is { } prior)
        {
            if (prior.TeamId == teamId && prior.ActivityId == activityId && prior.SubmittedBy == actor &&
                prior.Purpose == purpose && prior.Amount == amount) return prior;
            throw new ApiException(409, "Mã báo cáo này đã được sử dụng.");
        }
        if (campaign.Media.Any(media => media.Id == requestId)) throw new ApiException(409, "Mã báo cáo này đã được sử dụng.");
        Match(campaign, version);

        await using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        var (contentType, name) = bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ? ("image/png", "minh-chung.png")
            : bytes.AsSpan().StartsWith(new byte[] { 255, 216, 255 }) ? ("image/jpeg", "minh-chung.jpg")
            : bytes.AsSpan().StartsWith("%PDF-"u8) ? ("application/pdf", "minh-chung.pdf")
            : throw new ApiException(400, "Minh chứng chi phí chỉ nhận ảnh JPG, PNG hoặc tệp PDF.");
        var (team, _, activity) = RequireTeamActivity(campaign, teamId, activityId);
        var now = DateTimeOffset.UtcNow;
        var entry = new TeamExpense(requestId, teamId, activityId, team.Name, activity.Title, actor, purpose, amount, contentType, now, "PENDING");
        var root = UploadRoot();
        Directory.CreateDirectory(root);
        var storage = $"{Guid.NewGuid():N}.bin";
        try
        {
            await File.WriteAllBytesAsync(Path.Combine(root, storage), bytes, ct);
            campaign.Media.Add(new CampaignMedia { Id = entry.Id, CampaignId = id, Kind = TeamExpenseMedia,
                FileName = name, ContentType = contentType, StoragePath = storage });
            campaign.UpdatedAt = now;
            Audit(campaign, actor, TeamExpenseAudit, purpose, JsonSerializer.Serialize(entry, SnapshotJson));
            await repository.Save(ct);
        }
        catch { RemoveUpload(storage); throw; }
        return entry;
    }

    public async Task<TeamExpense> DecideTeamExpense(Guid id, Guid expenseId, ReviewTeamExpense request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        if (!CanReviewTeamExpense(campaign, actor, permission)) throw new ApiException(403, "Bạn không có quyền duyệt báo cáo chi phí.");
        EnsureOperationalWritesOpen(campaign);
        Match(campaign, request.Version);
        var item = ReadTeamExpenses(campaign).FirstOrDefault(row => row.Id == expenseId)
            ?? throw new ApiException(404, "Không tìm thấy báo cáo chi phí.");
        if (item.Status != "PENDING") throw new ApiException(409, "Báo cáo chi phí đã được xử lý.");
        var note = request.Note?.Trim();
        if (!request.Accept && string.IsNullOrWhiteSpace(note)) throw new ApiException(400, "Nhập lý do từ chối báo cáo chi phí.");
        var reviewed = item with { Status = request.Accept ? "ACKNOWLEDGED" : "REJECTED",
            ReviewNote = note, ReviewedAt = DateTimeOffset.UtcNow };
        campaign.UpdatedAt = reviewed.ReviewedAt.Value;
        Audit(campaign, actor, TeamExpenseAudit, note ?? "", JsonSerializer.Serialize(reviewed, SnapshotJson));
        await repository.Save(ct);
        return reviewed;
    }

    public async Task<CampaignMedia> TeamExpenseEvidence(Guid id, Guid expenseId, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var entry = ReadTeamExpenses(campaign).FirstOrDefault(row => row.Id == expenseId)
            ?? throw new ApiException(404, "Không tìm thấy báo cáo chi phí.");
        await RequireTeamExpenseAccess(id, entry.TeamId, entry.ActivityId, actor, false, ct);
        var media = campaign.Media.SingleOrDefault(item => item.Kind == TeamExpenseMedia && item.Id == expenseId)
            ?? throw new ApiException(404, "Không tìm thấy tệp.");
        if (media.StoragePath is not string storage || Path.GetFileName(storage) != storage)
            throw new ApiException(404, "Không tìm thấy tệp.");
        var path = Path.Combine(UploadRoot(), storage);
        if (!File.Exists(path)) throw new ApiException(404, "Không tìm thấy tệp.");
        media.Content = await File.ReadAllBytesAsync(path, ct);
        return media;
    }

    private static IEnumerable<TeamExpense> ReadTeamExpenses(Campaign campaign) => campaign.Reviews
        .Where(row => row.Action == TeamExpenseAudit && row.SubmittedSnapshot is not null)
        .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
        .Select(row => JsonSerializer.Deserialize<TeamExpense>(row.SubmittedSnapshot!, SnapshotJson))
        .OfType<TeamExpense>().DistinctBy(row => row.Id);

    private static bool CanReviewTeamExpense(Campaign campaign, Guid actor, OrganizationPermission permission) =>
        permission.Roles.Contains("OWNER") || HasAssignment(campaign, actor, permission, "CAMPAIGN_MANAGER") ||
        HasAssignment(campaign, actor, permission, "FINANCE_MANAGER");
}
