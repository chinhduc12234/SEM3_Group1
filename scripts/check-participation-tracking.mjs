import assert from "node:assert/strict";
import test from "node:test";
import { participationNextStep } from "../frontend/src/features/account/participation/participationTracking.ts";

test("waiting and rejected registrations keep distinct guidance", () => {
  for (const status of ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED", "REJECTED"]) {
    assert.equal(participationNextStep({ status, offers: [] }, "ACTIVE").key, status);
  }
});

test("assignment guidance separates confirmed, legacy pending and inactive slots", () => {
  const approved = (...statuses) => ({ status: "APPROVED", offers: statuses.map(status => ({ status })) });
  assert.equal(participationNextStep(approved("OFFERED", "CONFIRMED"), "ACTIVE").key, "CONFIRMED");
  assert.equal(participationNextStep(approved("OFFERED"), "ACTIVE").key, "OFFERED");
  assert.equal(participationNextStep(approved("EXPIRED", "RELEASED"), "ACTIVE").key, "NO_ACTIVE_SLOT");
  assert.equal(participationNextStep(approved(), "ACTIVE").key, "NO_ACTIVE_SLOT");
});

test("campaign lifecycle takes priority and unknown campaigns never offer the schedule", () => {
  const confirmed = { status: "APPROVED", offers: [{ status: "CONFIRMED" }] };
  for (const state of ["POSTPONED", "CANCELLED", "CLOSED"]) {
    assert.equal(participationNextStep(confirmed, state).key, state);
  }
  assert.equal(participationNextStep(confirmed, undefined).key, "CAMPAIGN_UNAVAILABLE");
});
