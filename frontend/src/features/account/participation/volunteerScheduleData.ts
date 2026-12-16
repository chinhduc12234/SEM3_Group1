import type { Offer } from "./VolunteerActivityData";

export type VolunteerScheduleActivity = {
  id: string; title: string; start: string | null; end: string | null; location: string;
  description?: string;
  scheduleChanged?: boolean; cancelled?: boolean;
};
export type VolunteerSchedulePin = { latitude: number; longitude: number };
type VolunteerScheduleDay = {
  id: string; date: string | null; title: string; location: string; objective?: string; approved?: boolean;
  mapPin?: VolunteerSchedulePin | null; activities: VolunteerScheduleActivity[];
};
type VolunteerScheduleGroup = {
  id: string; name: string; dayId: string | null; activityId: string | null;
  teamName: string | null; teamLeaderName: string | null; activityIds?: string[] | null;
  cancelledActivityIds?: string[] | null;
};

export type VolunteerScheduleOpenings = {
  lifecycleStatus?: "POSTPONED" | "CANCELLED" | "SUSPENDED" | "TERMINATED" | null;
  campaignTitle: string; location: string; online?: boolean;
  groups: VolunteerScheduleGroup[]; days: VolunteerScheduleDay[];
};

export function confirmedGroupSchedules(status: string, offers: readonly Offer[], openings: VolunteerScheduleOpenings) {
  if (status !== "APPROVED") return [];
  const claimed = new Set(offers.filter((offer) => offer.status === "CONFIRMED").map((offer) => offer.groupId));
  return openings.groups.filter((group) => claimed.has(group.id)).map((group) => {
    const activityIds = group.activityIds == null ? null : new Set(group.activityIds);
    const cancelled = new Set(group.cancelledActivityIds);
    const days = openings.days.filter((day) => day.approved !== false).flatMap((day) => {
      if (activityIds === null && day.id !== group.dayId) return [];
      const activities = day.activities.filter((activity) => activityIds !== null
        ? activityIds.has(activity.id) : group.activityId === null || group.activityId === activity.id);
      if (!activities.length && (activityIds !== null || group.activityId !== null)) return [];
      return [{ ...day, activities: activities.map((activity) => cancelled.has(activity.id) ? { ...activity, cancelled: true } : activity)
        .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "")) }];
    }).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    return { group, days };
  });
}
