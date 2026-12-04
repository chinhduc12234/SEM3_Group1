import { test } from "node:test";
import assert from "node:assert/strict";
import { managementNextAction } from "../frontend/src/features/campaigns/management/managementNextAction.ts";

const roles = (overrides) => ({ owner: false, manager: false, assigned: false, own: false, ...overrides });

test("an owner gets the review action for a proposal submitted by another person", () => {
  assert.equal(managementNextAction("PENDING_CONCEPT_APPROVAL", roles({ owner: true }), false)?.suffix, "/workflow");
  assert.equal(managementNextAction("PENDING_CONCEPT_APPROVAL", roles({ owner: true, own: true }), false), undefined);
});

test("final review and assignment point to the workflow for the authorized role", () => {
  assert.equal(managementNextAction("CONCEPT_APPROVED", roles({ owner: true }), false)?.label, "Phân công phụ trách");
  assert.equal(managementNextAction("PLANNING", roles({ manager: true, assigned: true }), false)?.label, "Rà soát và gửi duyệt");
  assert.equal(managementNextAction("PLANNING", roles({ manager: true }), false), undefined);
});

test("published campaigns use readiness unless they predate the workflow", () => {
  assert.equal(managementNextAction("PUBLISHED", roles({ owner: true }), false)?.suffix, "/readiness");
  assert.equal(managementNextAction("PUBLISHED", roles({ owner: true }), true), undefined);
});
