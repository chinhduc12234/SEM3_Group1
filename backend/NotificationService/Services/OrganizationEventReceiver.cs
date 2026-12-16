using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotificationService.Data;
using NotificationService.Models;
using Shared;

namespace NotificationService.Services;

public sealed class OrganizationEventReceiver(NotificationDb db, IHttpClientFactory clients, NotificationPreferences preferences)
{
    public async Task Receive(OrganizationNotificationEvent item, CancellationToken ct)
    {
        if (item.EventId == Guid.Empty || item.OrganizationId == Guid.Empty || item.ApplicantUserId == Guid.Empty ||
            item.Action is not ("SUBMITTED" or "APPROVE" or "REQUEST_CHANGES" or "REJECT") ||
            string.IsNullOrWhiteSpace(item.OrganizationName) || item.OrganizationName.Length > 200 || item.OccurredAt == default)
            throw new ApiException(400, "Sự kiện thông báo không hợp lệ.");
        await Store(item.EventId, item, () => OrganizationNotifications(item, ct), ct);
    }

    public Task ReceiveFileIncident(FileIncidentNotice item, CancellationToken ct) =>
        Store(item.EventId, item, () => Task.FromResult(new[] { new Notification
        {
            EventId = item.EventId, UserId = item.UserId, OrganizationId = item.OrganizationId,
            Kind = "FILE_BLOCKED", Title = "Có tệp cần thay thế",
            Message = "Một tệp trong hồ sơ của bạn đã bị chặn sau khi kiểm tra an toàn.",
            Url = "/account/file-incidents"
        } }), ct);

    public Task ReceiveAssignment(CampaignAssignmentEvent item, CancellationToken ct)
    {
        var variants = (item.ScheduleChanged ? 1 : 0) + (item.CampaignStarted ? 1 : 0) +
            (item.ActivityReportId.HasValue ? 1 : 0) + (item.CampaignReady ? 1 : 0) +
            (item.ActivityChanged is null ? 0 : 1) + (item.OperationalNotice is null ? 0 : 1) +
            (item.SavedRecruitmentObservedAt.HasValue ? 1 : 0) + (item.LifecycleAction is null ? 0 : 1);
        if (item.EventId == Guid.Empty || item.OrganizationId == Guid.Empty || item.CampaignId == Guid.Empty ||
            item.UserId == Guid.Empty || string.IsNullOrWhiteSpace(item.CampaignTitle) || item.CampaignTitle.Length > 200 ||
            item.Roles is null || item.Roles.Length > 3 ||
            ((item.ScheduleChanged || item.CampaignReady || item.ActivityChanged is not null || item.OperationalNotice is not null || item.SavedRecruitmentObservedAt.HasValue || item.LifecycleAction is not null)
                ? item.Roles.Length != 0 : item.Roles.Length == 0) ||
            (item.ActivityChanged is { } change && (change.ActivityId == Guid.Empty || string.IsNullOrWhiteSpace(change.ActivityTitle) || change.ActivityTitle.Length > 200)) ||
            variants > 1 || item.LifecycleAction is not (null or "POSTPONED" or "CANCELLED" or "ACTIVE" or "SUSPENDED" or "RESUMED" or "TERMINATED") ||
            item.Roles.Any(role => role is not ("CAMPAIGN_MANAGER" or "VOLUNTEER_COORDINATOR" or "FINANCE_MANAGER")))
            throw new ApiException(400, "Sự kiện phân công không hợp lệ.");
        if (item.LifecycleAction is { } lifecycle)
        {
            var notice = new Notification
            {
                EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = item.UserId,
                Kind = "CAMPAIGN_LIFECYCLE_" + lifecycle,
                Title = lifecycle switch
                {
                    "POSTPONED" => "Chiến dịch tạm hoãn",
                    "CANCELLED" => "Chiến dịch đã hủy",
                    "SUSPENDED" => "Chương trình đang tạm dừng",
                    "RESUMED" => "Chương trình đã tiếp tục",
                    "TERMINATED" => "Chương trình đã kết thúc sớm",
                    _ => "Chiến dịch đã mở lại"
                },
                Message = item.CampaignTitle,
                Url = $"/chien-dich/{item.CampaignId}"
            };
            return Store(item.EventId, item, () => Task.FromResult(new[] { notice }), ct);
        }
        if (item.OperationalNotice is not null)
        {
            var operational = OperationalNotifications.Create(item);
            return Store(item.EventId, item, () => Task.FromResult(new[] { operational }), ct);
        }
        if (item.SavedRecruitmentObservedAt.HasValue)
        {
            var recruitment = new Notification
            {
                EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = item.UserId,
                Kind = "CAMPAIGN_SAVED_RECRUITMENT", Title = "Chương trình đã lưu đang có suất tình nguyện",
                Message = item.CampaignTitle, Url = $"/chien-dich/{item.CampaignId}#tham-gia"
            };
            return Store(item.EventId, item, () => Task.FromResult(new[] { recruitment }), ct);
        }
        var roles = item.Roles.Select(role => role switch
        {
            "CAMPAIGN_MANAGER" => "Quản lý chiến dịch",
            "VOLUNTEER_COORDINATOR" => "Quản lý vận hành",
            _ => "Quản lý tài chính"
        });
        if (item.AssignmentRevoked)
        {
            if (variants != 0 || item.Roles.Length != 1) throw new ApiException(400, "Thông báo bàn giao không hợp lệ.");
            var handover = new Notification
            {
                EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = item.UserId,
                Kind = "CAMPAIGN_ASSIGNMENT_REVOKED", Title = "Phân công chiến dịch đã được bàn giao",
                Message = $"Vai trò: {string.Join(", ", roles)}. Hồ sơ: {item.CampaignTitle}.",
                Url = $"/chien-dich/{item.CampaignId}"
            };
            return Store(item.EventId, item, () => Task.FromResult(new[] { handover }), ct);
        }
        var notification = new Notification
        {
            EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = item.UserId,
            Kind = item.ActivityChanged is not null ? "CAMPAIGN_ACTIVITY_CHANGED" : item.CampaignReady ? "CAMPAIGN_READY" : item.ScheduleChanged ? "CAMPAIGN_SCHEDULE_CHANGED" : item.CampaignStarted ? "CAMPAIGN_STARTED" : item.ActivityReportId.HasValue ? "ACTIVITY_PHOTO_REPORT" : "CAMPAIGN_ASSIGNED",
            Title = item.ActivityChanged is { } changed ? changed.Cancelled ? "Hoạt động đã bị hủy" : "Lịch hoạt động đã thay đổi" :
                item.CampaignReady ? "Chương trình đã sẵn sàng bắt đầu" :
                item.ScheduleChanged ? "Địa điểm hoạt động đã thay đổi" : item.CampaignStarted ? "Chương trình đã bắt đầu" :
                item.ActivityReportId.HasValue ? "Có báo cáo ảnh hoạt động mới" : "Bạn được phân công một hồ sơ",
            Message = item.ActivityChanged is { } activity ? $"{item.CampaignTitle} · {activity.ActivityTitle}" :
                variants > 0 ? item.CampaignTitle : $"Vai trò: {string.Join(", ", roles)}. Hồ sơ: {item.CampaignTitle}.",
            Url = item.ActivityChanged is { } slot ? $"/chien-dich/{item.CampaignId}#activity-{slot.ActivityId}" :
                item.ScheduleChanged ? $"/chien-dich/{item.CampaignId}" : item.CampaignStarted || item.CampaignReady
                ? $"/organizations/{item.OrganizationId}/manage/campaigns/{item.CampaignId}/readiness"
                : item.ActivityReportId.HasValue
                ? $"/organizations/{item.OrganizationId}/manage/campaigns/{item.CampaignId}?tab=operations#activity-reports"
                : $"/organizations/{item.OrganizationId}/manage/campaigns?campaign={item.CampaignId}"
        };
        return Store(item.EventId, item, () => Task.FromResult(new[] { notification }), ct);
    }

    private async Task<Notification[]> OrganizationNotifications(OrganizationNotificationEvent item, CancellationToken ct)
    {
        Guid[] recipients;
        if (item.Action == "SUBMITTED")
        {
            using var response = await clients.CreateClient("identity").GetAsync("internal/accounts/administrators", ct);
            response.EnsureSuccessStatusCode();
            recipients = await response.Content.ReadFromJsonAsync<Guid[]>(ct) ?? [];
            if (recipients.Length == 0) throw new ApiException(503, "Chưa có quản trị viên nhận thông báo.");
        }
        else recipients = [item.ApplicantUserId];

        var title = item.Action switch
        {
            "SUBMITTED" => "Có hồ sơ tổ chức cần xét duyệt",
            "APPROVE" => "Tổ chức của bạn đã được phê duyệt",
            "REQUEST_CHANGES" => "Hồ sơ tổ chức cần bổ sung",
            _ => "Hồ sơ tổ chức đã bị từ chối"
        };
        return recipients.Distinct().Select(user => new Notification { EventId = item.EventId, OrganizationId = item.OrganizationId, UserId = user,
                Kind = item.Action, Title = title, Message = item.OrganizationName + ". Mở hồ sơ để xem chi tiết và hướng dẫn xử lý.",
                Url = item.Action == "SUBMITTED" ? $"/admin/organizations/{item.OrganizationId}" :
                    item.Action == "APPROVE" ? $"/organizations/{item.OrganizationId}/manage" : $"/organizations/{item.OrganizationId}" }).ToArray();
    }

    private async Task Store<T>(Guid eventId, T payload, Func<Task<Notification[]>> makeNotifications, CancellationToken ct)
    {
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload))));
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), NotificationPreferences.EventGate);
        if (!await gate.Acquire(ct)) throw new ApiException(503, "Hệ thống đang tiếp nhận sự kiện, vui lòng thử lại.");
        var existing = await db.ReceivedEvents.AsNoTracking().SingleOrDefaultAsync(x => x.Id == eventId, ct);
        if (existing is not null)
        {
            if (existing.PayloadHash != hash) throw new ApiException(409, "Mã sự kiện đã tồn tại với nội dung khác.");
            return;
        }
        var notifications = await makeNotifications();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        db.ReceivedEvents.Add(new ReceivedEvent { Id = eventId, PayloadHash = hash });
        foreach (var notification in notifications)
        {
            if (!await preferences.Include(notification, ct)) continue;
            db.Notifications.Add(notification);
            var devices = await db.Subscriptions.Where(x => x.UserId == notification.UserId && x.IsActive).ToListAsync(ct);
            foreach (var device in devices) db.Deliveries.Add(new PushDelivery { NotificationId = notification.Id,
                SubscriptionId = device.Id, UserId = notification.UserId, SessionId = device.SessionId });
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
    }
}
