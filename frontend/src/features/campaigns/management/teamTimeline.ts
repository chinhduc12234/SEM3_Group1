type Activity = { status: string };
type Day = { id: string; activities: Activity[] };

export function workCounts(activities: Activity[]) {
  let done = 0;
  let cancelled = 0;
  for (const { status } of activities) {
    if (status === "COMPLETED") done++;
    if (status === "CANCELLED") cancelled++;
  }
  return { done, cancelled, open: activities.length - done - cancelled };
}

export function suggestedTeamStep(days: Day[], needsAttendance: boolean) {
  if (needsAttendance) return "attendance";
  const unfinished = days.find((day) => workCounts(day.activities).open > 0);
  if (unfinished) return unfinished.id;
  return days.some((day) => day.activities.length) ? "result" : days[0]?.id ?? "result";
}
