using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using CampaignService.Contracts;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    public async Task<object> Nearby(int[] provinces, bool online, int page, CancellationToken ct)
    {
        if (provinces.Length > 34 || provinces.Any(code => code is < 1 or > 99) ||
            online == (provinces.Length > 0))
            throw new ApiException(400, "Chọn tỉnh, vùng hoặc sự kiện trực tuyến.");

        const int pageSize = 12;
        var selectedProvinces = JsonSerializer.Serialize(provinces.Distinct());
        // The final submission is the public plan, including approved pre-launch location updates.
        var now = DateTimeOffset.UtcNow;
        var earliestDay = DateOnly.FromDateTime(now.UtcDateTime.AddDays(-1));
        var records = await db.Database.SqlQuery<NearbySnapshot>($"""
            SELECT c.Id, c.Title, c.CampaignType, c.Location, published.SubmittedSnapshot AS Snapshot,
                (SELECT TOP(1) m.Id FROM Media m WHERE m.CampaignId = c.Id AND m.Kind = 'COVER' ORDER BY m.Id) AS CoverMediaId,
                (SELECT STRING_AGG(CONVERT(nvarchar(max), JSON_VALUE(proposal.SubmittedSnapshot, '$.before.activityId')), ',')
                 FROM Reviews approval JOIN Reviews proposal
                    ON proposal.Id = TRY_CONVERT(uniqueidentifier, approval.SubmittedSnapshot) AND proposal.CampaignId = c.Id
                 WHERE approval.CampaignId = c.Id AND approval.Action = {ScheduleApprove}) AS RelocatedActivities
            FROM Campaigns c
            CROSS APPLY (
                SELECT TOP(1) r.SubmittedSnapshot FROM Reviews r
                WHERE r.CampaignId = c.Id AND r.Action = 'FINAL_SUBMIT'
                ORDER BY r.CreatedAt DESC, r.Id DESC
            ) published
            CROSS APPLY (
                SELECT MIN(d.Date) AS NextDate
                FROM OPENJSON(published.SubmittedSnapshot, '$.operations.days') WITH (
                    Date date '$.date', Location nvarchar(400) '$.location',
                    ProvinceCode int '$.address.province.code', ExtraReason nvarchar(1000) '$.extraReason',
                    ExtraApprovedAt nvarchar(50) '$.extraApprovedAt'
                ) d
                WHERE d.Date >= {earliestDay}
                AND (d.ExtraReason IS NULL OR d.ExtraApprovedAt IS NOT NULL)
                AND ({online} = 1 OR COALESCE(d.ProvinceCode,
                    CASE WHEN d.Location = c.Location THEN TRY_CONVERT(int, JSON_VALUE(published.SubmittedSnapshot, '$.concept.plannedAddress.province.code')) END
                    ) IN (SELECT value FROM OPENJSON({selectedProvinces})))
            ) firstDay
            WHERE c.Status = 'PUBLISHED' AND c.StartedAt IS NULL AND c.VolunteerTarget > 0 AND c.OperationsConfirmedAt IS NOT NULL
            AND firstDay.NextDate IS NOT NULL
            AND ({online} = 1 AND JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat') = 'ONLINE' OR
                 {online} = 0 AND COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat'), '') <> 'ONLINE')
            ORDER BY firstDay.NextDate, c.Id
            OFFSET {(page - 1) * pageSize} ROWS FETCH NEXT {pageSize + 1} ROWS ONLY
            """).ToListAsync(ct);

        var items = records.Take(pageSize).Select(row =>
        {
            var snapshot = JsonSerializer.Deserialize<FinalSnapshot>(row.Snapshot, SnapshotJson)!;
            var timezone = TimeZoneInfo.FindSystemTimeZoneById(snapshot.Concept.Timezone);
            var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, timezone).DateTime);
            // A text-only relocation does not establish a province or a map pin for that activity.
            var relocated = (row.RelocatedActivities ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
            var groups = (snapshot.Operations.VolunteerGroups ?? []).Where(group => group.VolunteerCount > 0).ToArray();
            var days = snapshot.Operations.Days.Where(day => day.Date >= today && IsApprovedExecutionDay(day))
                .OrderBy(day => day.Date).Select(day =>
                {
                    var province = day.Address?.Province ?? (day.Location == row.Location ? snapshot.Concept.PlannedAddress?.Province : null);
                    var groupIds = groups.Where(group => day.Activities.Any(activity =>
                        group.CoversActivity(day.Id, activity.Id) &&
                        (online || !relocated.Contains(activity.Id.ToString()) || activity.Location == day.Location)))
                        .Select(group => group.Id).ToArray();
                    return new NearbyDay(day.Date!.Value, day.Title, online ? "" : day.Location,
                        online ? null : province?.Code, online ? null : province?.Name, online ? null : day.MapPin, groupIds);
                }).Where(day => day.GroupIds.Length > 0 && (online || day.ProvinceCode is int code && provinces.Contains(code))).ToArray();
            return new { row.Id, row.Title, row.CampaignType, row.CoverMediaId, Days = days };
        }).Where(item => item.Days.Length > 0).ToArray();
        return new { page, hasMore = records.Count > pageSize, items };
    }

    private sealed record NearbyDay(DateOnly Date, string Title, string Location, int? ProvinceCode, string? Province,
        OperationsMapPin? MapPin, Guid[] GroupIds);

    private sealed class NearbySnapshot
    {
        public Guid Id { get; set; }
        public string Title { get; set; } = "";
        public string CampaignType { get; set; } = "";
        public string Location { get; set; } = "";
        public string Snapshot { get; set; } = "";
        public Guid? CoverMediaId { get; set; }
        public string? RelocatedActivities { get; set; }
    }
}
