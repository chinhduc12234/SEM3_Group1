import assert from "node:assert/strict";
import test from "node:test";
import { confirmedGroupSchedules } from "../frontend/src/features/account/participation/volunteerScheduleData.ts";

const activity = (id, start, extra = {}) => ({
  id, title: id, start, end: null, location: "",
  ...extra,
});
const day = (id, date, activities) => ({ id, date, title: id, location: "", activities });
const group = (id, extra = {}) => ({ id, name: id, dayId: null, activityId: null, ...extra });
const offer = (groupId, status = "CONFIRMED") => ({ id: groupId, groupId, status });
const openings = {
  campaignTitle: "",
  location: "",
  groups: [
    group("confirmed", { activityIds: ["changed", "cancelled", "first"] }),
    group("offered", { activityIds: ["unconfirmed"] }),
    group("released", { activityIds: ["released-only"] }),
    group("legacy", { dayId: "second-day", activityId: "unconfirmed" }),
    group("empty", { dayId: "first-day", activityIds: [] }),
  ],
  days: [
    day("second-day", "2026-12-04", [
      activity("unconfirmed", "08:00:00"),
      activity("cancelled", "14:00:00", { cancelled: true }),
      activity("changed", "12:00:00", { scheduleChanged: true, location: "New activity location" }),
    ]),
    day("first-day", "2026-12-03", [activity("first", "09:00:00"), activity("released-only", "08:00:00")]),
  ],
};

test("confirmed volunteers see only group-matched activities, sorted chronologically", () => {
  const result = confirmedGroupSchedules("APPROVED", [
    offer("confirmed"), offer("offered", "OFFERED"), offer("released", "RELEASED"),
  ], openings);
  assert.deepEqual(result.map(({ group }) => group.id), ["confirmed"]);
  assert.deepEqual(result[0].days.map(({ id }) => id), ["first-day", "second-day"]);
  assert.deepEqual(result[0].days.map(({ activities }) => activities.map(({ id }) => id)), [
    ["first"], ["changed", "cancelled"],
  ]);
  assert.equal(result[0].days[1].activities[0].scheduleChanged, true);
  assert.equal(result[0].days[1].activities[0].location, "New activity location");
  assert.equal(result[0].days[1].activities[1].cancelled, true);
});

test("legacy single activity assignments are scoped and empty explicit lists fail closed", () => {
  const result = confirmedGroupSchedules("APPROVED", [offer("legacy"), offer("empty")], openings);
  assert.deepEqual(result[0].days.map(({ activities }) => activities.map(({ id }) => id)), [["unconfirmed"]]);
  assert.deepEqual(result[1].days, []);
});

test("nonapproved or unresolved assignments expose no schedule content", () => {
  assert.deepEqual(confirmedGroupSchedules("WAITLISTED", [offer("confirmed")], openings), []);
  assert.deepEqual(confirmedGroupSchedules("APPROVED", [offer("missing")], openings), []);
});
