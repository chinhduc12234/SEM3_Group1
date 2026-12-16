using Microsoft.EntityFrameworkCore;
using NotificationService.Data;
using NotificationService.Models;
using Shared;

namespace NotificationService.Services;

public sealed record NotificationPreferenceView(bool ActivityReminders, bool SavedRecruitment);
public sealed record ChangeNotificationPreference(bool? ActivityReminders, bool? SavedRecruitment);

public sealed class NotificationPreferences(NotificationDb db)
{
    internal const string EventGate = "GiveAid.Notification.Receive";

    public async Task<NotificationPreferenceView> Read(Guid user, CancellationToken ct)
    {
        var row = await db.Preferences.AsNoTracking().SingleOrDefaultAsync(row => row.UserId == user, ct);
        return View(row);
    }

    public async Task<NotificationPreferenceView> Change(Guid user, ChangeNotificationPreference request, CancellationToken ct)
    {
        if (!request.ActivityReminders.HasValue && !request.SavedRecruitment.HasValue)
            throw new ApiException(400, "Chọn ít nhất một nhóm thông báo tùy chọn.");
        await using var gate = new SqlSessionLock(db.Database.GetDbConnection(), EventGate);
        if (!await gate.Acquire(ct)) throw new ApiException(503, "Đang đồng bộ thông báo. Vui lòng thử lại.");
        var row = await db.Preferences.SingleOrDefaultAsync(row => row.UserId == user, ct);
        if (row is null)
        {
            row = new NotificationPreference { UserId = user };
            db.Preferences.Add(row);
        }
        if (request.ActivityReminders.HasValue) row.MuteActivityReminders = !request.ActivityReminders.Value;
        if (request.SavedRecruitment.HasValue) row.MuteSavedRecruitment = !request.SavedRecruitment.Value;
        await db.SaveChangesAsync(ct);
        return View(row);
    }

    internal async Task<bool> Include(Notification item, CancellationToken ct)
    {
        if (item.Kind is not ("CAMPAIGN_ACTIVITY_REMINDER" or "CAMPAIGN_SAVED_RECRUITMENT")) return true;
        var view = await Read(item.UserId, ct);
        return item.Kind == "CAMPAIGN_ACTIVITY_REMINDER" ? view.ActivityReminders : view.SavedRecruitment;
    }

    private static NotificationPreferenceView View(NotificationPreference? row) => new(row?.MuteActivityReminders != true,
        row?.MuteSavedRecruitment != true);
}
