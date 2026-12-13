using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shared;
using VolunteerService.Contracts;
using VolunteerService.Data;

namespace VolunteerService.Services;

public sealed partial class VolunteerRegistrationService
{
    public async Task<VolunteerAvailability> Availability(Guid campaignId, CancellationToken ct)
    {
        var openings = await campaignOpenings.Get(campaignId, ct)
            ?? throw new ApiException(404, "Chiến dịch chưa mở đăng ký tình nguyện viên.");
        var assigned = await repository.CountActiveAssignments(campaignId, openings.Groups.Select(group => group.Id).ToArray(), ct);
        var confirmed = await repository.CountConfirmedAssignments(campaignId, ct);
        var now = DateTimeOffset.UtcNow;
        return new(campaignId, await repository.CountSubmitted(campaignId, ct), openings.Groups.Select(group =>
            new VolunteerGroupAvailability(group.Id, assigned.GetValueOrDefault(group.Id), confirmed.GetValueOrDefault(group.Id),
                group.Target, !openings.OperationalWritesClosed && openings.RegistrationOpen &&
                    HasOpenSpot(group, openings, assigned, now))).ToArray(),
            await repository.CountConfirmedVolunteers(campaignId, ct));
    }

    private static bool HasOpenSpot(CampaignVolunteerOpeningGroup group, CampaignVolunteerOpenings openings,
        Dictionary<Guid, int> counts, DateTimeOffset now) =>
        counts.GetValueOrDefault(group.Id) < group.Target && Deadline(group, openings, now) > now;

    private static bool CanAutoApprove(VolunteerRegistration row, CampaignVolunteerOpeningGroup group) =>
        !group.RequiresReview && group.CategoryId != "SAFETY" &&
        row.DateOfBirth is DateOnly birthDate && group.Date is DateOnly date && birthDate.AddYears(18) <= date;

    public async Task<VolunteerRegistrationMine[]> Mine(Guid userId, int page, Guid? campaignId, string? stage, CancellationToken ct) =>
        (await repository.Mine(userId, page, campaignId, stage, ct)).Select(MineView).ToArray();

    public async Task<VolunteerRegistrationMine> Mine(Guid userId, Guid id, CancellationToken ct)
    {
        var row = await FindMine(userId, id, ct);
        if (row.Status == "WITHDRAWN") throw new ApiException(404, "Hồ sơ này không còn khả dụng.");
        return MineView(row) with { Profile = new VolunteerRegistrationProfile(
            row.FullName, row.Email, row.PhoneNumber, row.DateOfBirth, row.Occupation, row.Skills, row.Experience,
            row.Motivation, row.EmergencyContactName, row.EmergencyContactPhone, Dates(row), row.CommitsToAllDays,
            row.GroupPreferences.OrderBy(group => group.PreferenceRank).Select(group => group.GroupId).ToArray()) };
    }

    public Task<VolunteerParticipationHistory[]> ParticipationHistory(Guid userId, int page, CancellationToken ct) =>
        repository.ParticipationHistory(userId, page, ct);

    public Task<VolunteerRemovalHistory[]> RemovalHistory(Guid userId, int page, Guid? registrationId, CancellationToken ct) =>
        repository.RemovalHistory(userId, page, registrationId, ct);

    public async Task<VolunteerRegistrationMine> Respond(Guid userId, Guid registrationId, Guid offerId, bool accept, CancellationToken ct)
    {
        var located = await FindMine(userId, registrationId, ct);
        await using var gate = await repository.LockCampaign(located.CampaignId, ct);
        var openings = await campaignOpenings.Get(located.CampaignId, ct);
        VolunteerOperationalWrites.EnsureOpen(openings?.OperationalWritesClosed == true);
        var row = (await repository.FindForUpdate(registrationId, ct))!;
        var offer = row.GroupAssignments.SingleOrDefault(candidate => candidate.Id == offerId)
            ?? throw new ApiException(404, "Không tìm thấy ca tình nguyện.");
        var now = DateTimeOffset.UtcNow;
        if (accept)
        {
            if (openings?.LifecycleStatus is not null) throw new ApiException(409, "Chiến dịch đang hoãn hoặc đã hủy.");
            if (row.Status != "APPROVED" || offer.Status != "ACTIVE") throw new ApiException(409, "Ca này không còn được giữ cho bạn.");
            if (offer.ConfirmedAt.HasValue) return MineView(row);
            if (offer.ConfirmBy <= now) throw new ApiException(410, "Đã hết hạn xác nhận ca.");
            var group = openings?.Groups.SingleOrDefault(candidate => candidate.Id == offer.GroupId);
            if (openings is null || group is null || Deadline(group, openings, now) <= now)
                throw new ApiException(409, "Lịch của ca này đã thay đổi hoặc ca đã bắt đầu.");
            offer.ConfirmedAt = now;
        }
        else
        {
            if (offer.Status == "REMOVED") return MineView(row);
            offer.Status = "REMOVED";
            if (!row.GroupAssignments.Any(candidate => candidate.Status == "ACTIVE")) row.Status = "WITHDRAWN";
        }
        row.UpdatedAt = now;
        await SaveAndPromote(accept ? null : openings, now, ct);
        return MineView(row);
    }

    public async Task<VolunteerRegistrationMine> Withdraw(Guid userId, Guid registrationId, CancellationToken ct)
    {
        var located = await FindMine(userId, registrationId, ct);
        await using var gate = await repository.LockCampaign(located.CampaignId, ct);
        var openings = await campaignOpenings.Get(located.CampaignId, ct);
        VolunteerOperationalWrites.EnsureOpen(openings?.OperationalWritesClosed == true);
        var row = (await repository.FindForUpdate(registrationId, ct))!;
        if (row.Status == "WITHDRAWN") return MineView(row);
        if (row.Status == "REJECTED") throw new ApiException(409, "Hồ sơ đã có quyết định từ chối.");
        var now = DateTimeOffset.UtcNow;
        ReleaseRegistration(row, now);
        await SaveAndPromote(openings, now, ct);
        return MineView(row);
    }

    private static void ReleaseRegistration(VolunteerRegistration row, DateTimeOffset now)
    {
        foreach (var offer in row.GroupAssignments.Where(offer => offer.Status == "ACTIVE")) offer.Status = "REMOVED";
        row.Status = "WITHDRAWN";
        row.UpdatedAt = now;
    }

    public async Task RefreshOffers(Guid campaignId, CancellationToken ct)
    {
        await using var gate = await repository.LockCampaign(campaignId, ct);
        var openings = await campaignOpenings.Get(campaignId, ct);
        if (openings?.OperationalWritesClosed == true || openings?.LifecycleStatus is not null) return;
        var now = DateTimeOffset.UtcNow;
        var rows = await repository.UnconfirmedAssignments(campaignId, ct);
        foreach (var row in rows)
        {
            foreach (var offer in row.GroupAssignments.Where(offer => offer.Status == "ACTIVE" && offer.ConfirmedAt is null))
            {
                offer.ConfirmBy = null;
                offer.ConfirmedAt = offer.AssignedAt;
            }
            row.UpdatedAt = now;
        }
        if (rows.Length > 0 || openings is not null) await SaveAndPromote(openings, now, ct);
    }

    public async Task RefreshWaitlist(Guid campaignId, CancellationToken ct)
    {
        await using var gate = await repository.LockCampaign(campaignId, ct);
        var openings = await campaignOpenings.Get(campaignId, ct);
        if (openings is null || openings.LifecycleStatus is not null || openings.OperationalWritesClosed ||
            !openings.RegistrationOpen && openings.RegistrationOpensOn is null) return;
        await Promote(openings, DateTimeOffset.UtcNow, ct);
    }

    private async Task SaveAndPromote(CampaignVolunteerOpenings? openings, DateTimeOffset now, CancellationToken ct)
    {
        if (openings is null)
        {
            await repository.Save(ct);
            return;
        }
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await repository.Save(ct);
        await Promote(openings, now, ct);
        await transaction.CommitAsync(ct);
    }

    private async Task Promote(CampaignVolunteerOpenings openings, DateTimeOffset now, CancellationToken ct,
        Dictionary<Guid, int>? counts = null)
    {
        if (openings.LifecycleStatus is not null) return;
        counts ??= await repository.CountActiveAssignments(openings.CampaignId, openings.Groups.Select(group => group.Id).ToArray(), ct);
        const int batchSize = 200;
        var inspected = 0;
        // The campaign lock keeps the queue stable and changes are saved after reading all needed batches.
        while (openings.Groups.Any(group => HasOpenSpot(group, openings, counts, now)))
        {
            var waiting = await repository.Waitlist(openings.CampaignId, inspected, batchSize, ct);
            foreach (var row in waiting) PlaceAutomatic(row, openings, counts, now);
            inspected += waiting.Length;
            if (waiting.Length < batchSize) break;
        }
        if (inspected > 0) await repository.Save(ct);
    }

    private void PlaceAutomatic(VolunteerRegistration row, CampaignVolunteerOpenings openings, Dictionary<Guid, int> counts, DateTimeOffset now)
    {
        var dates = Dates(row) ?? [];
        var compatible = openings.Groups.Where(group => FitsAvailableDates(group, openings, dates) &&
            Deadline(group, openings, now) > now).ToArray();
        var eligible = compatible.Where(group => CanAutoApprove(row, group)).ToArray();
        var chosen = eligible.FirstOrDefault(group => counts.GetValueOrDefault(group.Id) < group.Target);
        if (chosen is not null)
        {
            ApproveAutomatic(row, chosen, openings, now);
            counts[chosen.Id] = counts.GetValueOrDefault(chosen.Id) + 1;
            return;
        }
        var status = eligible.Length == 0 ? "UNDER_REVIEW" : "WAITLISTED";
        if (status == row.Status) return;
        row.Status = status;
        row.UpdatedAt = now;
        row.ReviewNote = status == "WAITLISTED" ? "Các nhóm phù hợp đã đủ suất." :
            "Ca phù hợp cần kiểm tra tuổi, kỹ năng hoặc lịch tham gia.";
        if (status == "UNDER_REVIEW") Notify(row, now, status, manager: true);
        Notify(row, now, status);
    }

    private void ApproveAutomatic(VolunteerRegistration row, CampaignVolunteerOpeningGroup group,
        CampaignVolunteerOpenings openings, DateTimeOffset now)
    {
        Offer(row, group, openings, now, Guid.Empty);
        row.ReviewedAt = now;
        row.ReviewNote = "Hồ sơ được duyệt tự động và đã được xếp vào nhóm.";
        row.Status = "APPROVED";
        row.UpdatedAt = now;
        Notify(row, now, "OFFERED");
    }

    private void Offer(VolunteerRegistration row, CampaignVolunteerOpeningGroup group, CampaignVolunteerOpenings openings,
        DateTimeOffset now, Guid actor)
    {
        var offer = row.GroupAssignments.SingleOrDefault(assignment => assignment.GroupId == group.Id);
        if (offer is null)
        {
            offer = new VolunteerGroupAssignment { RegistrationId = row.Id, CampaignId = row.CampaignId, GroupId = group.Id };
            row.GroupAssignments.Add(offer);
            repository.AddAssignments([offer]);
        }
        offer.Status = "ACTIVE";
        offer.AssignedBy = actor;
        offer.AssignedAt = now;
        offer.ConfirmBy = null;
        offer.ConfirmedAt = now;
    }

    private static DateTimeOffset Deadline(CampaignVolunteerOpeningGroup group, CampaignVolunteerOpenings openings, DateTimeOffset now)
    {
        if (group.Date is not DateOnly date) return now;
        var day = openings.Days.FirstOrDefault(item => item.Id == group.DayId);
        var start = day?.Activities.Where(item => group.ActivityId == null || item.Id == group.ActivityId)
            .Select(item => item.Start).Min() ?? TimeOnly.MinValue;
        var timezone = TimeZoneInfo.FindSystemTimeZoneById(openings.Timezone ?? "Asia/Ho_Chi_Minh");
        var local = date.ToDateTime(start);
        var begins = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, timezone), TimeSpan.Zero);
        return begins < now.AddHours(48) ? begins : now.AddHours(48);
    }

    private static bool FitsAvailableDates(CampaignVolunteerOpeningGroup group, CampaignVolunteerOpenings openings, DateOnly[] dates) =>
        group.ActivityIds is { Length: > 0 } ids
            ? openings.Days.Where(day => day.Activities.Any(activity => ids.Contains(activity.Id)))
                .All(day => day.Date is DateOnly date && dates.Contains(date))
            : group.Date is DateOnly date && dates.Contains(date);

    private static bool IsOverlapping(CampaignVolunteerOpeningGroup group, List<CampaignVolunteerOpeningGroup> chosen, CampaignVolunteerOpenings openings)
    {
        static IEnumerable<(Guid DayId, TimeOnly? Start, TimeOnly? End)> Slots(
            CampaignVolunteerOpeningGroup group, CampaignVolunteerOpenings openings)
        {
            if (group.ActivityIds is { Length: > 0 } ids)
                return openings.Days.SelectMany(day => day.Activities.Where(activity => ids.Contains(activity.Id))
                    .Select(activity => (day.Id, activity.Start, activity.End)));
            if (group.DayId is not Guid dayId) return [];
            var slot = openings.Days.FirstOrDefault(day => day.Id == dayId)?.Activities
                .FirstOrDefault(activity => activity.Id == group.ActivityId);
            return [(dayId, slot?.Start, slot?.End)];
        }

        var existing = chosen.SelectMany(other => Slots(other, openings)).ToArray();
        return Slots(group, openings).Any(slot => existing.Any(other => slot.DayId == other.DayId &&
            (slot.Start is null || slot.End is null || other.Start is null || other.End is null ||
                slot.Start < other.End && other.Start < slot.End)));
    }

    private async Task<VolunteerRegistration> FindMine(Guid userId, Guid id, CancellationToken ct)
    {
        var row = await repository.FindForReview(id, ct);
        return row is not null && row.UserId == userId ? row : throw new ApiException(404, "Không tìm thấy hồ sơ tình nguyện.");
    }

    private static DateOnly[]? Dates(VolunteerRegistration row) => row.AvailableDatesJson is null
        ? null : JsonSerializer.Deserialize<DateOnly[]>(row.AvailableDatesJson);

    private static VolunteerRegistrationMine MineView(VolunteerRegistration row)
    {
        var now = DateTimeOffset.UtcNow;
        return new(row.Id, row.CampaignId, row.Status, row.RejectionReason ?? row.ReviewNote, row.CreatedAt,
            row.GroupAssignments.Select(offer => new VolunteerOfferView(offer.Id, offer.GroupId,
                offer.Status == "REMOVED" ? "RELEASED" : offer.ConfirmedAt.HasValue ? "CONFIRMED" : offer.ConfirmBy <= now ? "EXPIRED" : "OFFERED",
                offer.ConfirmBy, offer.ConfirmedAt)).ToArray());
    }

    private void Notify(VolunteerRegistration row, DateTimeOffset now, string? outcome = null, bool manager = false)
    {
        var item = new VolunteerRegistrationNotificationEvent(Guid.NewGuid(), row.CampaignId, row.Id, row.FullName, now,
            outcome is not null && !manager ? row.UserId : null, outcome);
        repository.AddNotificationOutbox(new VolunteerNotificationOutbox { Id = item.EventId, RegistrationId = row.Id,
            Payload = JsonSerializer.Serialize(item), CreatedAt = now, NextAttemptAt = now });
    }
}
