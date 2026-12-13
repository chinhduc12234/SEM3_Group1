import assert from "node:assert/strict";
import test from "node:test";
import { isPublicReturnPath, protectedReturnPath } from "../frontend/src/features/auth/forms/signInReturnPath.ts";

const id = "2a6f01e9-b610-4eb2-8ea1-87474b3b9452";
const detail = `/account/participation/${id}`;

test("account dashboards, filters, and schedule links are valid login destinations", () => {
  for (const path of [
    "/account/file-incidents", "/account/participation", "/account/participation?stage=WAITING",
    `/account/participation?campaignId=${id}&stage=APPROVED`,
    `/account/participation?stage=REJECTED&campaignId=${id}`, detail,
    detail + "#my-schedule", detail + "#schedule-2026-12-13", detail + "#activity-" + id,
    "/account/payments?payment=" + id,
  ]) assert.equal(isPublicReturnPath(path), true, path);
});

test("protected redirects keep only recognized schedule fragments", () => {
  assert.equal(protectedReturnPath(detail, "", "#my-schedule"), detail + "#my-schedule");
  assert.equal(protectedReturnPath(detail, "", "#unexpected"), detail);
  assert.equal(protectedReturnPath("/account/participation", "?stage=WAITING", ""), "/account/participation?stage=WAITING");
});

test("unexpected parameters and untrusted destinations stay outside the allowlist", () => {
  for (const path of [
    "//external.example/account/file-incidents", "/account/file-incidents?redirect=https://external.example",
    "/account/participation?stage=INVALID", "/account/participation?stage=WAITING&stage=REJECTED",
    "/account/participation?campaignId=invalid", detail + "#unexpected", detail + "/extra",
  ]) assert.equal(isPublicReturnPath(path), false, path);
});
