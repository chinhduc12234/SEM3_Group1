using System.Text.Json;
using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using CampaignService.Contracts;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    // Province Open API v1 to v2 codes for the mergers in Resolution 202/2025/QH15.
    // Codes shared by both editions retain their meaning for discovery.
    private static readonly IReadOnlyDictionary<int, int> LegacyProvinceCodes = new Dictionary<int, int>
    {
        [2] = 8, [6] = 19, [10] = 15, [17] = 25, [26] = 25, [27] = 24, [30] = 31, [34] = 33,
        [35] = 37, [36] = 37, [45] = 44, [49] = 48, [54] = 66, [58] = 56, [60] = 68, [62] = 51,
        [64] = 52, [67] = 68, [70] = 75, [72] = 80, [74] = 79, [77] = 79, [83] = 86, [84] = 86,
        [87] = 82, [89] = 91, [93] = 92, [94] = 92, [95] = 96
    };

    public async Task<object> Nearby(int[] provinces, string[] provinceNames, bool online, int page, CancellationToken ct)
    {
        provinceNames ??= [];
        if (provinces.Length > 34 || provinceNames.Length > 34 ||
            provinces.Any(code => code is < 1 or > 99) ||
            provinceNames.Any(name => string.IsNullOrWhiteSpace(name) || name.Length > 100) ||
            online == (provinces.Length > 0))
            throw new ApiException(400, "Chọn tỉnh, vùng hoặc sự kiện trực tuyến.");

        const int pageSize = 12;
        var currentCodes = provinces.ToHashSet();
        var selectedProvinces = JsonSerializer.Serialize(currentCodes);
        var selectedLegacyProvinces = JsonSerializer.Serialize(currentCodes.Concat(LegacyProvinceCodes
            .Where(pair => currentCodes.Contains(pair.Value)).Select(pair => pair.Key)).Distinct());
        var selectedProvinceNames = JsonSerializer.Serialize(provinceNames);
        const int batchSize = 48;
        Task<List<NearbySnapshot>> LoadCandidates(int offset) => db.Database.SqlQuery<NearbySnapshot>($"""
            SELECT c.Id, c.Title, c.CampaignType, c.Location, c.StartDate, c.ConceptDetails, c.OperationsPlan,
                published.SubmittedSnapshot AS Snapshot,
                (SELECT TOP(1) m.Id FROM Media m WHERE m.CampaignId = c.Id AND m.Kind = 'COVER' ORDER BY m.Id) AS CoverMediaId,
                (SELECT STRING_AGG(CONVERT(nvarchar(max), JSON_VALUE(
                    CASE WHEN ISJSON(proposal.SubmittedSnapshot) = 1 THEN proposal.SubmittedSnapshot END, '$.before.activityId')), ',')
                 FROM Reviews approval JOIN Reviews proposal
                    ON proposal.Id = TRY_CONVERT(uniqueidentifier, approval.SubmittedSnapshot) AND proposal.CampaignId = c.Id
                 WHERE approval.CampaignId = c.Id AND approval.Action = {ScheduleApprove}
                    AND proposal.Action = {ScheduleProposal}) AS RelocatedActivities
            FROM Campaigns c
            OUTER APPLY (
                SELECT TOP(1) r.SubmittedSnapshot FROM Reviews r
                WHERE r.CampaignId = c.Id AND r.Action = 'FINAL_SUBMIT'
                ORDER BY r.CreatedAt DESC, r.Id DESC
            ) published
            CROSS APPLY (
                SELECT MIN(d.Date) AS NextDate
                FROM OPENJSON(published.SubmittedSnapshot, '$.operations.days') WITH (
                    Date date '$.date',
                    ExtraReason nvarchar(1000) '$.extraReason', ExtraApprovedAt nvarchar(50) '$.extraApprovedAt'
                ) d
                WHERE d.ExtraReason IS NULL OR d.ExtraApprovedAt IS NOT NULL
            ) firstDay
            WHERE c.Status = 'PUBLISHED'
            AND ({online} = 1 AND COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat'),
                    JSON_VALUE(c.ConceptDetails, '$.eventFormat'), '') = 'ONLINE' OR
                 {online} = 0 AND COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat'),
                    JSON_VALUE(c.ConceptDetails, '$.eventFormat'), '') <> 'ONLINE' AND (
                    EXISTS (
                        SELECT 1
                        FROM OPENJSON(published.SubmittedSnapshot, '$.operations.days') WITH (
                            Location nvarchar(400) '$.location', ProvinceCode int '$.address.province.code',
                            AddressMode nvarchar(10) '$.address.mode'
                        ) d
                        CROSS APPLY (VALUES (
                            COALESCE(d.ProvinceCode, CASE WHEN d.Location = c.Location
                               THEN COALESCE(TRY_CONVERT(int, JSON_VALUE(published.SubmittedSnapshot, '$.concept.plannedAddress.province.code')),
                                   TRY_CONVERT(int, JSON_VALUE(c.ConceptDetails, '$.plannedAddress.province.code'))) END),
                            CASE WHEN d.ProvinceCode IS NOT NULL THEN d.AddressMode
                               WHEN d.Location = c.Location THEN COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.plannedAddress.mode'),
                                   JSON_VALUE(c.ConceptDetails, '$.plannedAddress.mode')) END
                        )) address(ProvinceCode, AddressMode)
                        WHERE address.AddressMode = 'LEGACY' AND address.ProvinceCode IN (SELECT value FROM OPENJSON({selectedLegacyProvinces}))
                           OR COALESCE(address.AddressMode, '') <> 'LEGACY' AND address.ProvinceCode IN (SELECT value FROM OPENJSON({selectedProvinces}))
                           OR EXISTS (SELECT 1 FROM OPENJSON({selectedProvinceNames}) n
                               WHERE COALESCE(d.Location, '') COLLATE Latin1_General_100_CI_AI
                                   LIKE N'%' + n.value COLLATE Latin1_General_100_CI_AI + N'%')
                           OR TRY_CONVERT(int, JSON_VALUE(CASE WHEN ISJSON(c.AdditionalDetails) = 1
                                THEN c.AdditionalDetails END, '$.province.code')) IN
                                (SELECT value FROM OPENJSON({selectedLegacyProvinces}))
                    )
                    OR EXISTS (SELECT 1 FROM OPENJSON({selectedProvinceNames}) n
                        WHERE COALESCE(c.Location, '') COLLATE Latin1_General_100_CI_AI
                            LIKE N'%' + n.value COLLATE Latin1_General_100_CI_AI + N'%')
                 ))
            ORDER BY COALESCE(firstDay.NextDate, c.StartDate) DESC, c.PublishedAt DESC, c.Id
            OFFSET {offset} ROWS FETCH NEXT {batchSize} ROWS ONLY
            """).ToListAsync(ct);

        object? Project(NearbySnapshot row)
        {
            var snapshot = row.Snapshot is null ? null : JsonSerializer.Deserialize<FinalSnapshot>(row.Snapshot, SnapshotJson);
            var concept = snapshot?.Concept ?? (row.ConceptDetails is null
                ? null : JsonSerializer.Deserialize<CampaignConcept>(row.ConceptDetails, SnapshotJson));
            var operations = snapshot?.Operations ?? (row.OperationsPlan is null
                ? new OperationsPlan([], [], [])
                : JsonSerializer.Deserialize<OperationsPlan>(row.OperationsPlan, SnapshotJson) ?? new OperationsPlan([], [], []));
            var relocated = (row.RelocatedActivities ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
            var groups = (operations.VolunteerGroups ?? []).Where(group => group.VolunteerCount > 0).ToArray();
            var baseProvinceName = provinceNames.FirstOrDefault(name => ContainsLocation(row.Location, name));
            var days = operations.Days.Where(IsApprovedExecutionDay)
                .OrderBy(day => day.Date).Select(day =>
                {
                    var address = day.Address?.Province is not null ? day.Address
                        : day.Location == row.Location ? concept?.PlannedAddress : null;
                    var province = address?.Province;
                    var currentCode = address?.Mode == "LEGACY" && province is not null
                        ? LegacyProvinceCodes.GetValueOrDefault(province.Code, province.Code) : province?.Code;
                    var textProvinceName = provinceNames.FirstOrDefault(name => ContainsLocation(day.Location, name)) ??
                        (string.IsNullOrWhiteSpace(day.Location) || day.Location == row.Location ? baseProvinceName : null);
                    var matchesArea = online || currentCode is int code && currentCodes.Contains(code) ||
                        textProvinceName is not null;
                    var groupIds = groups.Where(group => day.Activities.Any(activity =>
                        group.CoversActivity(day.Id, activity.Id) &&
                        (online || !relocated.Contains(activity.Id.ToString()) || activity.Location == day.Location)))
                        .Select(group => group.Id).ToArray();
                    return new NearbyDay(day.Date!.Value, day.Title, online ? "" : day.Location,
                        online ? null : currentCode, online ? null : province?.Name ?? textProvinceName,
                        online ? null : day.MapPin, groupIds, matchesArea);
                }).Where(day => day.MatchesArea && day.GroupIds.Length > 0).Select(day => new NearbyDay(day.Date, day.Title, day.Location,
                    day.ProvinceCode, day.Province, day.MapPin, day.GroupIds)).ToArray();
            return days.Length == 0 ? null : new { row.Id, row.Title, row.CampaignType, row.CoverMediaId, row.Location, row.StartDate, Days = days };
        }

        // SQL narrows the candidate set. Actual volunteer group coverage and approved
        // relocations are evaluated against the published plan before paginating.
        var items = new List<object>(pageSize + 1);
        var remainingToSkip = (page - 1) * pageSize;
        for (var offset = 0; items.Count <= pageSize; offset += batchSize)
        {
            var records = await LoadCandidates(offset);
            foreach (var row in records)
            {
                if (Project(row) is not { } item) continue;
                if (remainingToSkip > 0) { remainingToSkip--; continue; }
                items.Add(item);
                if (items.Count > pageSize) break;
            }
            if (records.Count < batchSize) break;
        }
        return new { page, hasMore = items.Count > pageSize, items = items.Take(pageSize).ToArray() };
    }

    private sealed record NearbyDay(DateOnly Date, string Title, string Location, int? ProvinceCode, string? Province,
        OperationsMapPin? MapPin, Guid[] GroupIds, bool MatchesArea = true);

    private static bool ContainsLocation(string? location, string provinceName)
    {
        if (string.IsNullOrWhiteSpace(location)) return false;
        static string Normalize(string value) => string.Concat(value.Normalize(NormalizationForm.FormD)
            .Where(character => CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark))
            .Replace('đ', 'd').Replace('Đ', 'D');
        return Normalize(location).Contains(Normalize(provinceName), StringComparison.OrdinalIgnoreCase);
    }

    private sealed class NearbySnapshot
    {
        public Guid Id { get; set; }
        public string Title { get; set; } = "";
        public string CampaignType { get; set; } = "";
        public string Location { get; set; } = "";
        public DateOnly? StartDate { get; set; }
        public string? Snapshot { get; set; }
        public string? ConceptDetails { get; set; }
        public string? OperationsPlan { get; set; }
        public Guid? CoverMediaId { get; set; }
        public string? RelocatedActivities { get; set; }
    }
}
