using System.Globalization;
using NotificationService.Models;
using Shared;

namespace NotificationService.Services;

public static class OperationalNotifications
{
    public static Notification Create(CampaignAssignmentEvent item)
    {
        var notice = item.OperationalNotice ?? throw InvalidNotice();
        var office = notice.Audience is "OWNER" or "CAMPAIGN_MANAGER" or "FINANCE_MANAGER" or "VOLUNTEER_COORDINATOR";
        var volunteer = notice.Audience == "VOLUNTEER";
        if ((!office && !volunteer && notice.Audience is not ("FIELD" or "TEAM_LEAD" or "ACTIVITY_OPERATOR")) ||
            volunteer != notice.RegistrationId.HasValue ||
            notice.RegistrationId == Guid.Empty)
            throw InvalidNotice();

        var workspace = $"/organizations/{item.OrganizationId}/manage";
        var execution = $"{workspace}/campaigns/{item.CampaignId}/execution";
        var teamExecution = $"{workspace}/campaigns/{item.CampaignId}/team-execution";
        var url = notice.Audience switch
        {
            "VOLUNTEER" when notice is { Action: "REMINDER", ScheduledDate: { } reminderDate } =>
                $"/account/participation/{notice.RegistrationId}#schedule-{reminderDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}",
            "VOLUNTEER" => $"/account/participation/{notice.RegistrationId}#my-schedule",
            "FIELD" => $"{workspace}/field-work",
            "FINANCE_MANAGER" => $"{workspace}/budget/{item.CampaignId}",
            "ACTIVITY_OPERATOR" => execution,
            _ => teamExecution
        };
        var (kind, title, message) = notice switch
        {
            { Action: "STARTED", ScheduledDate: null, Summary: null } =>
                ("CAMPAIGN_STARTED", "Chương trình đã bắt đầu", item.CampaignTitle),
            { Action: "INCIDENT_ASSESS", ScheduledDate: null, Summary: null } when office && notice.Audience != "OWNER" =>
                ("CAMPAIGN_INCIDENT_ASSESS", "Cần báo cáo tình hình sự cố", item.CampaignTitle),
            { Action: "REMINDER", ScheduledDate: { } date, Summary: null } when date != default =>
                ("CAMPAIGN_ACTIVITY_REMINDER", "Nhắc lịch hoạt động ngày mai",
                    $"{item.CampaignTitle} · {date.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)}"),
            { Action: "COMPLETED", ScheduledDate: null, Summary: { } summary } when office &&
                summary.Total > 0 && summary.Completed >= 0 && summary.Cancelled >= 0 &&
                summary.Completed == summary.Total - summary.Cancelled =>
                ("CAMPAIGN_OPERATIONAL_COMPLETED", "Đã chốt toàn bộ công việc hiện trường",
                    $"{item.CampaignTitle} · Hoàn thành {summary.Completed}/{summary.Total} mục công việc · Hủy {summary.Cancelled}."),
            _ => throw InvalidNotice()
        };
        if (notice.Action == "COMPLETED")
            url = notice.Audience switch
            {
                "VOLUNTEER_COORDINATOR" => teamExecution,
                "FINANCE_MANAGER" => $"{workspace}/budget/{item.CampaignId}",
                _ => execution + "/summary"
            };
        if (notice.Action == "INCIDENT_ASSESS")
            url = $"{workspace}/campaigns/{item.CampaignId}/readiness#incidents";
        return new Notification
        {
            EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = item.UserId,
            Kind = kind, Title = title, Message = message, Url = url
        };
    }

    private static ApiException InvalidNotice() => new(400, "Thông báo vận hành không hợp lệ.");
}
