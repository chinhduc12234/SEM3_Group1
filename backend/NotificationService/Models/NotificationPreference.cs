namespace NotificationService.Models;

public sealed class NotificationPreference
{
    public Guid UserId { get; set; }
    public bool MuteActivityReminders { get; set; }
    public bool MuteSavedRecruitment { get; set; }
}
