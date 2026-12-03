using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string TeamEvidenceAudit = "TEAM_ACTIVITY_EVIDENCE";
    private const string TeamEvidenceMedia = "TEAM_ACTIVITY_PROOF";
    private sealed record TeamEvidenceRow(Guid TeamId, Guid ActivityId, Guid Actor, TeamExecutionEvidence Evidence);

    public async Task<TeamExecutionEvidence> UploadTeamExecutionEvidence(Guid id, Guid teamId, Guid activityId, Guid reportId,
        string? note, IFormFile file, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var (lane, _, activity) = RequireTeamActivity(campaign, teamId, activityId);
        if (!OwnsTeamActivity(lane, activity, actor)) throw new ApiException(403, "Bạn không có quyền cập nhật hoạt động của đội này.");
        EnsureTeamWritable(campaign);
        if (ActivityCancelled(campaign, activityId) ||
            ReadTeamExecutionStates(campaign).GetValueOrDefault((teamId, activityId))?.Status is "CANCELLED" or "COMPLETED" or "EXCEPTION_PENDING")
            throw new ApiException(409, "Hoạt động đã kết thúc hoặc có đề xuất đang chờ.");
        note = note?.Trim() ?? "";
        if (reportId == Guid.Empty || note.Length > 500 || file.Length is < 8 or > 5 * 1024 * 1024)
            throw new ApiException(400, "Ảnh tối đa 5 MB và ghi chú tối đa 500 ký tự.");
        if (ReadTeamEvidence(campaign).FirstOrDefault(row => row.Evidence.Id == reportId) is { } previous)
        {
            if (previous.TeamId == teamId && previous.ActivityId == activityId && previous.Actor == actor && previous.Evidence.Note == note)
                return previous.Evidence;
            throw new ApiException(409, "Mã báo cáo này đã được sử dụng.");
        }
        if (campaign.Media.Any(row => row.Id == reportId)) throw new ApiException(409, "Mã báo cáo này đã được sử dụng.");
        await using var stream = new MemoryStream();
        await file.CopyToAsync(stream, ct);
        var bytes = stream.ToArray();
        var mediaType = bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ? "image/png"
            : bytes.AsSpan().StartsWith(new byte[] { 255, 216, 255 }) ? "image/jpeg"
            : throw new ApiException(400, "Ảnh báo cáo chỉ nhận JPG hoặc PNG.");
        var member = (await access.Members(campaign.OrganizationId, ct)).FirstOrDefault(row => row.UserId == actor);
        var now = DateTimeOffset.UtcNow;
        var evidence = new TeamExecutionEvidence(reportId, note, now, member?.FullName ?? "Nhân sự vận hành");
        var storage = $"{Guid.NewGuid():N}.bin";
        Directory.CreateDirectory(UploadRoot());
        try
        {
            await File.WriteAllBytesAsync(Path.Combine(UploadRoot(), storage), bytes, ct);
            campaign.Media.Add(new CampaignMedia { Id = reportId, CampaignId = id, Kind = TeamEvidenceMedia,
                ContentType = mediaType, FileName = mediaType == "image/png" ? "minh-chung.png" : "minh-chung.jpg", StoragePath = storage });
            campaign.UpdatedAt = now;
            Audit(campaign, actor, TeamEvidenceAudit, snapshot: JsonSerializer.Serialize(new TeamEvidenceRow(teamId, activityId, actor, evidence), SnapshotJson));
            await repository.Save(ct);
        }
        catch { RemoveUpload(storage); throw; }
        return evidence;
    }

    public async Task<CampaignMedia> DownloadTeamExecutionEvidence(Guid id, Guid teamId, Guid activityId, Guid reportId,
        Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await access.Require(campaign.OrganizationId, actor, FieldRoles, ct);
        var (lane, _, activity) = RequireTeamActivity(campaign, teamId, activityId);
        if (!OwnsTeamActivity(lane, activity, actor) && !CanViewTeamOverview(campaign, permission, actor))
            throw new ApiException(403, "Bạn không có quyền cập nhật hoạt động của đội này.");
        if (!TeamHasEvidence(campaign, teamId, activityId, reportId)) throw new ApiException(404, "Không tìm thấy tệp.");
        var media = campaign.Media.SingleOrDefault(row => row.Id == reportId && row.Kind == TeamEvidenceMedia)
            ?? throw new ApiException(404, "Không tìm thấy tệp.");
        if (media.StoragePath is not string storage || Path.GetFileName(storage) != storage)
            throw new ApiException(404, "Không tìm thấy tệp.");
        var path = Path.Combine(UploadRoot(), storage);
        if (!File.Exists(path)) throw new ApiException(404, "Không tìm thấy tệp.");
        media.Content = await File.ReadAllBytesAsync(path, ct);
        return media;
    }

    private static TeamEvidenceRow[] ReadTeamEvidence(Campaign campaign) => TeamRows<TeamEvidenceRow>(campaign, TeamEvidenceAudit).ToArray();

    private static bool TeamHasEvidence(Campaign campaign, Guid teamId, Guid activityId, Guid proofId) =>
        ReadTeamEvidence(campaign).Any(row => row.TeamId == teamId && row.ActivityId == activityId && row.Evidence.Id == proofId);

    private static Guid NeedFreshTeamEvidence(TeamEvidenceRow[] evidence, TeamActivityState[] history, Guid teamId, Guid activityId, Guid? proofId) =>
        proofId is Guid id && evidence.Any(row => row.TeamId == teamId && row.ActivityId == activityId && row.Evidence.Id == id) &&
        !history.Any(row => row.EvidenceId == id) ? id : throw new ApiException(400, "Hãy gửi ảnh minh chứng mới của phần việc này.");
}
