import assert from "node:assert/strict";
import { test } from "node:test";
import { appointmentTime } from "../frontend/src/features/campaigns/components/donation/inKind.ts";

test("converts receiving-point wall time even when the device uses another timezone", () => {
  assert.equal(appointmentTime("2026-12-05T09:30", "Asia/Ho_Chi_Minh"), "2026-12-05T02:30:00.000Z");
  assert.equal(appointmentTime("2026-12-05T09:30", "Asia/Kathmandu"), "2026-12-05T03:45:00.000Z");
});

test("rejects invalid and nonexistent wall times", () => {
  assert.throws(() => appointmentTime("2026-02-30T09:00", "Asia/Ho_Chi_Minh"));
  assert.throws(() => appointmentTime("2026-03-08T02:30", "America/New_York"));
});
