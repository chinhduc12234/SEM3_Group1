using System.Security.Cryptography;
using System.Text;

namespace Shared;

public sealed record OwnerDashboardPeriod(DateOnly From, DateOnly To)
{
    public (DateTimeOffset Start, DateTimeOffset End) Bounds()
    {
        if (From == DateOnly.MinValue || To == DateOnly.MaxValue || To < From)
            throw new ApiException(400, "Khoảng ngày báo cáo không hợp lệ.");
        var offset = TimeSpan.FromHours(7);
        return (new DateTimeOffset(From.ToDateTime(TimeOnly.MinValue), offset),
            new DateTimeOffset(To.AddDays(1).ToDateTime(TimeOnly.MinValue), offset));
    }
}

public sealed record OwnerDashboardScope(Guid[] CampaignIds, OwnerDashboardPeriod Period,
    OwnerAttendanceMark[]? TeamAttendance = null);
public sealed record OwnerCampaignScope(OwnerDashboardPeriod Period, Guid? CampaignId = null);
public sealed record OwnerAttendanceMark(Guid RegistrationId, DateOnly Date);
public sealed record OwnerStageCount(string Stage, int Count);
public sealed record OwnerFundingAmount(string Type, decimal Confirmed, decimal Expected);
public sealed record OwnerCampaignCard(Guid Id, string Title, string Type, string Stage, DateOnly? StartDate);
public sealed record OwnerCampaignWork(Guid CampaignId, string Title, string Kind, DateTimeOffset Since);
public sealed record OwnerCampaignAlert(Guid CampaignId, string Title, string Kind, DateOnly? DueDate);
public sealed record OwnerCampaignMetrics(int Campaigns, int Events, OwnerStageCount[] Stages,
    decimal FundraisingGoal, decimal EstimatedExpenses, decimal ActualExpenses, OwnerFundingAmount[] FundingSources,
    OwnerCampaignCard[] FeaturedCampaigns, OwnerCampaignWork[] PendingWork, int PendingWorkCount, OwnerCampaignAlert[] Alerts);
public sealed record OwnerCampaignDashboard(Guid[] CampaignIds, OwnerAttendanceMark[] TeamAttendance, OwnerCampaignMetrics Metrics);
public sealed record OwnerOperationsRow(string Title, string Stage, int Staff, int Completed, int Cancelled, int Open,
    bool CloseoutApproved, DateTimeOffset? ClosedAt, int? VolunteerAttendances, decimal? ActualExpenses);
public sealed record OwnerDonationPoint(DateOnly Date, decimal Amount, int Count);
public sealed record OwnerDonationMetrics(decimal ConfirmedAmount, int ConfirmedTransactions, OwnerDonationPoint[] Timeline);
public sealed record OwnerVolunteerMetrics(int Registrations, int Approved, int Waiting,
    int RegisteredPeople, int AttendingPeople, int AttendanceDays, int CompletingPeople, int CompletedTasks);
public sealed record OwnerVolunteerGroup(Guid Id, string Name, int Target, int MinimumConfirmed);
public sealed record OwnerVolunteerCampaign(Guid Id, string Title, string Stage, OwnerVolunteerGroup[] Groups);
public sealed record OwnerVolunteerCampaignScope(OwnerVolunteerCampaign[] Campaigns, OwnerAttendanceMark[] TeamAttendance);
public sealed record OwnerVolunteerCampaignStats(Guid CampaignId, OwnerVolunteerMetrics Metrics);
public sealed record OwnerVolunteerGroupStats(Guid CampaignId, Guid GroupId, int Confirmed);
public sealed record OwnerVolunteerRates(int EligiblePeople, int EligibleAttendees, int AttendeesWithCompletion);
public sealed record OwnerVolunteerBreakdown(OwnerVolunteerMetrics Totals, OwnerVolunteerRates Rates,
    OwnerVolunteerCampaignStats[] Campaigns, OwnerVolunteerGroupStats[] Groups);

public static class OwnerDashboardInternalAccess
{
    public static void Require(string? expected, string supplied)
    {
        if (string.IsNullOrWhiteSpace(expected) || !CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(expected)), SHA256.HashData(Encoding.UTF8.GetBytes(supplied))))
            throw new ApiException(401, "Yêu cầu nội bộ không hợp lệ.");
    }
}
