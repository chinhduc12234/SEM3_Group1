import assert from "node:assert/strict";
import { test } from "node:test";
import { suggestedTeamStep, workCounts } from "../frontend/src/features/campaigns/management/teamTimeline.ts";

const day = (id, ...statuses) => ({ id, activities: statuses.map((status) => ({ status })) });

test("suggests day-one attendance when it can still be recorded", () => {
  assert.equal(suggestedTeamStep([day("first", "PENDING")], true), "attendance");
});

test("opens the earliest unfinished day and distinguishes cancelled from completed", () => {
  const days = [day("first", "COMPLETED", "CANCELLED"), day("second", "EXCEPTION_PENDING"), day("third", "IN_PROGRESS")];
  assert.equal(suggestedTeamStep(days, false), "second");
  assert.deepEqual(workCounts(days[0].activities), { done: 1, cancelled: 1, open: 0 });
});

test("suggests results only when work exists and is all resolved", () => {
  assert.equal(suggestedTeamStep([day("empty"), day("finished", "CANCELLED")], false), "result");
  assert.equal(suggestedTeamStep([day("empty")], false), "empty");
  assert.equal(suggestedTeamStep([], false), "result");
});
