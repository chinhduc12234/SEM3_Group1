import assert from "node:assert/strict";
import test from "node:test";
import { paymentRowState } from "../frontend/src/features/account/screens/paymentRowState.ts";

const now = Date.parse("2026-12-13T10:00:00Z");
const expires = "2026-12-13T10:10:00Z";

test("only a pending live payment on an active campaign has an OTP action", () => {
  for (const payment of ["PENDING", "OTP_PENDING"]) {
    assert.equal(paymentRowState(payment, expires, "ACTIVE", now).canContinue, true);
    for (const status of ["POSTPONED", "CANCELLED", "CLOSED", undefined]) {
      assert.equal(paymentRowState(payment, expires, status, now).canContinue, false);
    }
  }
});

test("view preserves confirmed records and expires only pending payments", () => {
  assert.equal(paymentRowState("OTP_PENDING", expires, "ACTIVE", now + 600_000).status, "EXPIRED");
  assert.deepEqual(paymentRowState("CONFIRMED", expires, "CANCELLED", now + 600_000), {
    status: "CONFIRMED", pending: false, canContinue: false,
  });
});
