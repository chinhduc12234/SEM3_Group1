using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Shared;
using VolunteerService.Data;

namespace VolunteerService.Controllers;

[ApiController, Route("internal/owner-dashboard/volunteers")]
public sealed class InternalOwnerDashboardController(VolunteerDb db, IConfiguration configuration) : ControllerBase
{
    [HttpPost]
    public async Task<OwnerVolunteerMetrics> Read(OwnerDashboardScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return (await Metrics(scope, false, ct)).Totals;
    }

    [HttpPost("breakdown")]
    public Task<OwnerVolunteerBreakdown> Breakdown(OwnerDashboardScope scope, CancellationToken ct)
    {
        OwnerDashboardInternalAccess.Require(configuration["InternalApi:Key"], Request.Headers["X-Internal-Key"].ToString());
        return Metrics(scope, true, ct);
    }

    private async Task<OwnerVolunteerBreakdown> Metrics(OwnerDashboardScope scope, bool breakdown, CancellationToken ct)
    {
        var (start, end) = scope.Period.Bounds();
        var registrations = db.Registrations.AsNoTracking().Where(row => scope.CampaignIds.Contains(row.CampaignId));
        var submitted = await registrations.Where(row => row.CreatedAt >= start && row.CreatedAt < end)
            .GroupBy(row => new { row.CampaignId, row.UserId, row.Status })
            .Select(group => new { group.Key.CampaignId, group.Key.UserId, group.Key.Status, Count = group.Count() }).ToArrayAsync(ct);
        var attendance = await registrations.SelectMany(row => row.Attendances
            .Where(mark => (mark.Status == "PRESENT" || mark.Status == "LATE") &&
                (mark.CheckInAt ?? mark.MarkedAt) >= start && (mark.CheckInAt ?? mark.MarkedAt) < end)
            .Select(mark => new { row.UserId, row.CampaignId, At = mark.CheckInAt ?? mark.MarkedAt })).Distinct().ToArrayAsync(ct);
        var visits = attendance.Select(row => (row.UserId, row.CampaignId, Day: DateOnly.FromDateTime(row.At.ToOffset(TimeSpan.FromHours(7)).Date)))
            .ToHashSet();
        var teamMarks = scope.TeamAttendance ?? [];
        if (teamMarks.Length > 0)
        {
            var ids = teamMarks.Select(mark => mark.RegistrationId).Distinct().ToArray();
            var members = await registrations.Where(row => ids.Contains(row.Id))
                .Select(row => new { row.Id, row.UserId, row.CampaignId }).ToDictionaryAsync(row => row.Id, ct);
            foreach (var mark in teamMarks)
                if (members.TryGetValue(mark.RegistrationId, out var row))
                    visits.Add((row.UserId, row.CampaignId, mark.Date));
        }

        var completions = await registrations.SelectMany(row => row.TaskAssignments
            .Where(item => item.Status == "COMPLETED" && (item.CompletedAt ?? item.UpdatedAt) >= start &&
                (item.CompletedAt ?? item.UpdatedAt) < end)
            .Select(item => new { row.CampaignId, row.UserId })).GroupBy(row => row)
            .Select(group => new { group.Key.CampaignId, group.Key.UserId, Count = group.Count() }).ToArrayAsync(ct);
        var applicationsByCampaign = submitted.ToLookup(row => row.CampaignId);
        var visitsByCampaign = visits.ToLookup(row => row.CampaignId);
        var completionsByCampaign = completions.ToLookup(row => row.CampaignId);
        OwnerVolunteerMetrics Summarize(Guid? campaignId)
        {
            var applications = campaignId.HasValue ? applicationsByCampaign[campaignId.Value] : submitted;
            var attendanceRows = campaignId.HasValue ? visitsByCampaign[campaignId.Value] : visits;
            var tasks = campaignId.HasValue ? completionsByCampaign[campaignId.Value] : completions;
            return new(applications.Sum(row => row.Count), applications.Where(row => row.Status == "APPROVED").Sum(row => row.Count),
                applications.Where(row => row.Status is "SUBMITTED" or "UNDER_REVIEW" or "WAITLISTED").Sum(row => row.Count),
                applications.Select(row => row.UserId).Distinct().Count(), attendanceRows.Select(row => row.UserId).Distinct().Count(),
                attendanceRows.Count(), tasks.Select(row => row.UserId).Distinct().Count(), tasks.Sum(row => row.Count));
        }
        var totals = Summarize(null);
        if (!breakdown) return new(totals, new(0, 0, 0), [], []);
        var roster = await db.GroupAssignments.AsNoTracking().Where(row => scope.CampaignIds.Contains(row.CampaignId) &&
            row.Status == "ACTIVE" && row.ConfirmedAt != null && row.Registration.Status == "APPROVED")
            .Select(row => new { row.CampaignId, row.GroupId, row.Registration.UserId }).Distinct()
            .GroupBy(row => new { row.CampaignId, row.GroupId })
            .Select(group => new OwnerVolunteerGroupStats(group.Key.CampaignId, group.Key.GroupId, group.Count())).ToArrayAsync(ct);
        var approved = submitted.Where(row => row.Status == "APPROVED").Select(row => (row.CampaignId, row.UserId)).ToHashSet();
        var attendees = visits.Select(row => (row.CampaignId, row.UserId)).ToHashSet();
        var eligible = approved.Select(row => row.UserId).Distinct().Count();
        var attended = attendees.Where(approved.Contains).Select(row => row.UserId).Distinct().Count();
        var completed = completions.Where(row => attendees.Contains((row.CampaignId, row.UserId))).Select(row => row.UserId).Distinct().Count();
        return new(totals, new(eligible, attended, completed),
            scope.CampaignIds.Select(id => new OwnerVolunteerCampaignStats(id, Summarize(id))).ToArray(), roster);
    }
}
