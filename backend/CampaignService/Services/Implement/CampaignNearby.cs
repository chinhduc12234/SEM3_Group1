using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CampaignService.Contracts;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const double NearbyRadiusKm = 50;
    private const int NearbyPageSize = 12;

    private static readonly (int Code, string Label, string[] LegacyNames)[] DiscoveryProvinces =
    [
        (1, "Thành phố Hà Nội", ["Hanoi"]), (4, "Tỉnh Cao Bằng", []),
        (8, "Tỉnh Tuyên Quang", ["Hà Giang"]), (11, "Tỉnh Điện Biên", []),
        (12, "Tỉnh Lai Châu", []), (14, "Tỉnh Sơn La", []),
        (15, "Tỉnh Lào Cai", ["Yên Bái"]), (19, "Tỉnh Thái Nguyên", ["Bắc Kạn"]),
        (20, "Tỉnh Lạng Sơn", []), (22, "Tỉnh Quảng Ninh", []),
        (24, "Tỉnh Bắc Ninh", ["Bắc Giang"]), (25, "Tỉnh Phú Thọ", ["Vĩnh Phúc", "Hòa Bình"]),
        (31, "Thành phố Hải Phòng", ["Hải Dương", "Haiphong"]), (33, "Tỉnh Hưng Yên", ["Thái Bình"]),
        (37, "Tỉnh Ninh Bình", ["Hà Nam", "Nam Định"]), (38, "Tỉnh Thanh Hóa", []),
        (40, "Tỉnh Nghệ An", []), (42, "Tỉnh Hà Tĩnh", []),
        (44, "Tỉnh Quảng Trị", ["Quảng Bình"]), (46, "Thành phố Huế", ["Thừa Thiên Huế"]),
        (48, "Thành phố Đà Nẵng", ["Quảng Nam", "Danang"]), (51, "Tỉnh Quảng Ngãi", ["Kon Tum"]),
        (52, "Tỉnh Gia Lai", ["Bình Định"]), (56, "Tỉnh Khánh Hòa", ["Ninh Thuận"]),
        (66, "Tỉnh Đắk Lắk", ["Phú Yên"]), (68, "Tỉnh Lâm Đồng", ["Đắk Nông", "Bình Thuận"]),
        (75, "Tỉnh Đồng Nai", ["Bình Phước"]), (79, "Thành phố Hồ Chí Minh", ["Bình Dương", "Bà Rịa Vũng Tàu", "TPHCM", "HCM", "Sài Gòn"]),
        (80, "Tỉnh Tây Ninh", ["Long An"]), (82, "Tỉnh Đồng Tháp", ["Tiền Giang"]),
        (86, "Tỉnh Vĩnh Long", ["Bến Tre", "Trà Vinh"]), (91, "Tỉnh An Giang", ["Kiên Giang"]),
        (92, "Thành phố Cần Thơ", ["Sóc Trăng", "Hậu Giang", "Cantho"]), (96, "Tỉnh Cà Mau", ["Bạc Liêu"])
    ];

    private static readonly IReadOnlyDictionary<int, int> LegacyProvinceCodes = new Dictionary<int, int>
    {
        [2] = 8, [6] = 19, [10] = 15, [17] = 25, [26] = 25, [27] = 24, [30] = 31, [34] = 33,
        [35] = 37, [36] = 37, [45] = 44, [49] = 48, [54] = 66, [58] = 56, [60] = 68, [62] = 51,
        [64] = 52, [67] = 68, [70] = 75, [72] = 80, [74] = 79, [77] = 79, [83] = 86, [84] = 86,
        [87] = 82, [89] = 91, [93] = 92, [94] = 92, [95] = 96
    };

    private static readonly (int Code, string Name, string Normalized)[] DiscoveryProvinceNames = DiscoveryProvinces
        .SelectMany(province => province.LegacyNames.Prepend(province.Label)
            .Select(name => (province.Code, Name: name, Normalized: NormalizePlace(name))))
        .OrderByDescending(province => province.Normalized.Length).ToArray();

    public object NearbyAreas() => DiscoveryProvinces.Select(province => new { province.Code, Name = province.Label });

    public async Task<object> Nearby(int[] provinces, bool online, int page, OperationsMapPin? origin, CancellationToken ct)
    {
        var selected = provinces.ToHashSet();
        if (provinces.Length > DiscoveryProvinces.Length ||
            selected.Any(code => !DiscoveryProvinces.Any(province => province.Code == code)) ||
            (online ? 1 : 0) + (selected.Count > 0 ? 1 : 0) + (origin is null ? 0 : 1) != 1 ||
            origin is not null && !ValidPin(origin))
            throw new ApiException(400, "Chọn tỉnh, vùng, sự kiện trực tuyến hoặc vị trí hợp lệ.");

        const int batchSize = 48;
        Task<List<NearbySnapshot>> LoadCandidates(int offset) => db.Database.SqlQuery<NearbySnapshot>($"""
            SELECT c.Id, c.Title, c.CampaignType, c.Location, c.StartDate, c.ConceptDetails, c.OperationsPlan,
                published.SubmittedSnapshot AS Snapshot,
                TRY_CONVERT(int, JSON_VALUE(CASE WHEN ISJSON(c.AdditionalDetails) = 1 THEN c.AdditionalDetails END,
                    '$.province.code')) AS LegacyProvinceCode,
                (SELECT TOP(1) m.Id FROM Media m WHERE m.CampaignId = c.Id AND m.Kind = 'COVER' ORDER BY m.Id) AS CoverMediaId,
                (SELECT STRING_AGG(CONVERT(nvarchar(max), JSON_VALUE(
                    CASE WHEN ISJSON(proposal.SubmittedSnapshot) = 1 THEN proposal.SubmittedSnapshot END, '$.before.activityId')), ',')
                 FROM Reviews approval JOIN Reviews proposal
                    ON proposal.Id = TRY_CONVERT(uniqueidentifier, approval.SubmittedSnapshot) AND proposal.CampaignId = c.Id
                 WHERE approval.CampaignId = c.Id AND approval.Action = {ScheduleApprove}
                    AND proposal.Action = {ScheduleProposal}) AS RelocatedActivities,
                (SELECT r.SubmittedSnapshot AS Payload FROM Reviews r
                 WHERE r.CampaignId = c.Id AND r.Action = {ChangeDecided}
                 ORDER BY r.CreatedAt DESC, r.Id DESC FOR JSON PATH) AS ExecutionDecisions
            FROM Campaigns c
            OUTER APPLY (
                SELECT TOP(1) r.SubmittedSnapshot FROM Reviews r
                WHERE r.CampaignId = c.Id AND r.Action = {FinalSubmitAction}
                ORDER BY r.CreatedAt DESC, r.Id DESC
            ) published
            WHERE c.Status = 'PUBLISHED'
            AND ({online} = 1 AND COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat'),
                    JSON_VALUE(c.ConceptDetails, '$.eventFormat'), '') = 'ONLINE' OR
                 {online} = 0 AND COALESCE(JSON_VALUE(published.SubmittedSnapshot, '$.concept.eventFormat'),
                    JSON_VALUE(c.ConceptDetails, '$.eventFormat'), '') <> 'ONLINE')
            AND ({origin is null} = 1 OR EXISTS (
                SELECT 1 FROM OPENJSON(CASE WHEN published.SubmittedSnapshot IS NOT NULL
                    THEN JSON_QUERY(published.SubmittedSnapshot, '$.operations.days')
                    ELSE JSON_QUERY(c.OperationsPlan, '$.days') END)
                WITH (Latitude float '$.mapPin.latitude') pin WHERE pin.Latitude IS NOT NULL))
            ORDER BY c.StartDate DESC, c.PublishedAt DESC, c.Id
            OFFSET {offset} ROWS FETCH NEXT {batchSize} ROWS ONLY
            """).ToListAsync(ct);

        var items = new List<NearbyItem>();
        var skip = (page - 1) * NearbyPageSize;
        for (var offset = 0; ; offset += batchSize)
        {
            var records = await LoadCandidates(offset);
            foreach (var row in records)
            {
                var days = DiscoveryDays(row, online).Select(day => origin is null ? day : day with
                    { DistanceKm = day.MapPin is { } pin && ValidPin(pin) ? DistanceKm(origin, pin) : null })
                    .Where(day => online || (origin is null
                        ? day.ProvinceCode is int code && selected.Contains(code)
                        : day.DistanceKm is <= NearbyRadiusKm))
                    .OrderBy(day => day.DistanceKm).ThenByDescending(day => day.GroupIds.Length > 0)
                    .ThenBy(day => day.Date).ToArray();
                if (days.Length == 0) continue;
                if (origin is null && skip > 0) { skip--; continue; }
                items.Add(new(row.Id, row.Title, row.CampaignType, row.CoverMediaId, row.Location, row.StartDate, days, days[0].DistanceKm));
                if (origin is null && items.Count > NearbyPageSize) break;
            }
            if (records.Count < batchSize || origin is null && items.Count > NearbyPageSize) break;
        }

        var results = origin is null ? items.ToArray() : items.OrderBy(item => item.DistanceKm)
            .ThenBy(item => item.Id).Skip(skip).Take(NearbyPageSize + 1).ToArray();
        return new { page, radiusKm = origin is null ? (double?)null : NearbyRadiusKm,
            hasMore = results.Length > NearbyPageSize, items = results.Take(NearbyPageSize).ToArray() };
    }

    private static IEnumerable<NearbyDay> DiscoveryDays(NearbySnapshot row, bool online)
    {
        var snapshot = row.Snapshot is null ? null : JsonSerializer.Deserialize<FinalSnapshot>(row.Snapshot, SnapshotJson);
        var concept = snapshot?.Concept ?? (row.ConceptDetails is null
            ? null : JsonSerializer.Deserialize<CampaignConcept>(row.ConceptDetails, SnapshotJson));
        var operations = snapshot?.Operations ?? (row.OperationsPlan is null
            ? null : JsonSerializer.Deserialize<OperationsPlan>(row.OperationsPlan, SnapshotJson));
        var relocated = (row.RelocatedActivities ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var changes = JsonSerializer.Deserialize<NearbyDecision[]>(row.ExecutionDecisions ?? "[]", SnapshotJson)!
            .Select(decision => JsonSerializer.Deserialize<ExecutionChange>(decision.Payload, SnapshotJson))
            .OfType<ExecutionChange>().Where(change => change.Status == "APPROVED")
            .DistinctBy(change => change.Before.ActivityId).ToDictionary(change => change.Before.ActivityId);
        var groups = (operations?.VolunteerGroups ?? []).Where(group => group.VolunteerCount > 0).ToArray();
        var days = (operations?.Days ?? []).Where(IsApprovedExecutionDay).ToArray();

        NearbyDay Place(DateOnly? date, string title, string location, PlannedCampaignAddress? address,
            OperationsMapPin? pin, Guid[] groupIds, int? legacyCode = null)
        {
            if (online) return new(date, title, "", null, null, null, groupIds);
            var code = address?.Province?.Code;
            if (code is int legacy && address?.Mode == "LEGACY") code = LegacyProvinceCodes.GetValueOrDefault(legacy, legacy);
            var text = code is null ? ProvinceFromAddress(location) : null;
            code ??= text?.Code;
            if (code is null && legacyCode is int old) code = LegacyProvinceCodes.GetValueOrDefault(old, old);
            var label = address?.Province?.Name ?? text?.Name ?? DiscoveryProvinces.FirstOrDefault(province => province.Code == code).Label;
            return new(date, title, location, code, label, pin, groupIds);
        }

        if (days.Length == 0)
        {
            yield return Place(row.StartDate, "", row.Location, concept?.PlannedAddress, null, [], row.LegacyProvinceCode);
            yield break;
        }
        foreach (var day in days)
        {
            var usesBase = string.IsNullOrWhiteSpace(day.Location) || day.Location.Trim() == row.Location.Trim();
            var dayLocation = usesBase ? row.Location : day.Location;
            var points = day.Activities.Select(activity =>
            {
                var change = changes.GetValueOrDefault(activity.Id);
                var location = change?.After?.Location ?? activity.Location;
                var moved = (change?.After is not null || relocated.Contains(activity.Id.ToString())) &&
                    !string.IsNullOrWhiteSpace(location) && location.Trim() != dayLocation.Trim();
                // A distinct activity venue is discoverable only from its own address.
                var distinct = moved || (!string.IsNullOrWhiteSpace(location) && location.Trim() != dayLocation.Trim() &&
                    ProvinceFromAddress(location) is { } activityProvince &&
                    activityProvince.Code != (day.Address?.Province is { } province
                        ? (day.Address.Mode == "LEGACY" ? LegacyProvinceCodes.GetValueOrDefault(province.Code, province.Code) : province.Code)
                        : ProvinceFromAddress(dayLocation)?.Code));
                return (activity.Id, Location: online || !distinct ? dayLocation : location, Cancelled: change?.Kind == "CANCEL");
            }).Where(activity => !activity.Cancelled).GroupBy(activity => activity.Location).ToArray();

            if (day.Activities.Length == 0)
                yield return Place(day.Date, day.Title, dayLocation, day.Address ?? (usesBase ? concept?.PlannedAddress : null),
                    day.MapPin, [], usesBase ? row.LegacyProvinceCode : null);

            foreach (var point in points)
            {
                var main = point.Key == dayLocation;
                yield return Place(day.Date, day.Title, point.Key,
                    main ? day.Address ?? (usesBase ? concept?.PlannedAddress : null) : null, main ? day.MapPin : null,
                    groups.Where(group => point.Any(activity => group.CoversActivity(day.Id, activity.Id))).Select(group => group.Id).ToArray(),
                    main && usesBase ? row.LegacyProvinceCode : null);
            }
        }
    }

    private static (int Code, string Name)? ProvinceFromAddress(string location)
    {
        foreach (var part in location.Split([',', ';', '\n', '·'], StringSplitOptions.RemoveEmptyEntries).Reverse())
        {
            var text = NormalizePlace(part);
            foreach (var province in DiscoveryProvinceNames)
                if (text == province.Normalized || text.EndsWith(" " + province.Normalized, StringComparison.Ordinal))
                    return (province.Code, province.Name);
        }
        return null;
    }

    private static string NormalizePlace(string text)
    {
        var ascii = string.Concat(text.ToLowerInvariant().Normalize(NormalizationForm.FormD)
            .Where(character => CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark))
            .Replace('đ', 'd');
        return Regex.Replace(Regex.Replace(ascii, @"[^a-z0-9]+", " ").Trim(), @"^(thanh pho|tinh|tp)\s+", "");
    }

    private static bool ValidPin(OperationsMapPin pin) => pin.Latitude is >= -90 and <= 90 && pin.Longitude is >= -180 and <= 180;

    private static double DistanceKm(OperationsMapPin from, OperationsMapPin to)
    {
        const double radians = Math.PI / 180;
        var latitude = Math.Sin((to.Latitude - from.Latitude) * radians / 2);
        var longitude = Math.Sin((to.Longitude - from.Longitude) * radians / 2);
        var haversine = latitude * latitude + longitude * longitude * Math.Cos(from.Latitude * radians) * Math.Cos(to.Latitude * radians);
        return 6371.0088 * 2 * Math.Asin(Math.Sqrt(Math.Clamp(haversine, 0, 1)));
    }

    private sealed record NearbyDay(DateOnly? Date, string Title, string Location, int? ProvinceCode, string? Province,
        OperationsMapPin? MapPin, Guid[] GroupIds, double? DistanceKm = null);
    private sealed record NearbyItem(Guid Id, string Title, string CampaignType, Guid? CoverMediaId, string Location,
        DateOnly? StartDate, NearbyDay[] Days, double? DistanceKm);
    private sealed record NearbyDecision(string Payload);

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
        public int? LegacyProvinceCode { get; set; }
        public string? RelocatedActivities { get; set; }
        public string? ExecutionDecisions { get; set; }
    }
}