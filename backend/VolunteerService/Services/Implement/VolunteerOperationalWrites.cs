using Shared;

namespace VolunteerService.Services;

internal static class VolunteerOperationalWrites
{
    public static void EnsureOpen(bool closed)
    {
        if (closed)
            throw new ApiException(409, "Chương trình đang chờ duyệt hoặc đã kết thúc. Dữ liệu tình nguyện chỉ được xem.");
    }
}
