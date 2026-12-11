import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const team = readFileSync(new URL("../frontend/src/features/campaigns/management/CampaignTeamExecutionScreen.tsx", import.meta.url), "utf8");
const review = readFileSync(new URL("../frontend/src/features/campaigns/management/review/CampaignFinalReview.tsx", import.meta.url), "utf8");

test("team writes use the displayed version except after an evidence upload", () => {
  assert.match(team, /const version = evidenceUploaded \? \(await api<View>\(route\)\)\.version : view\.version/);
  assert.match(team, /JSON\.stringify\(\{ \.\.\.body, version \}\)/);
});

test("review exposes an explicit refresh after a conflict and clears notes after a successful write", () => {
  assert.match(review, /failure instanceof ApiError && failure\.status === 409/);
  assert.match(review, /function refreshReview\(\)/);
  assert.match(review, /await api<Campaign>[^;]+;[\s\S]*?setNote\(""\)/);
});

test("opening the attendance form pins its step across a refresh", () => {
  assert.match(team, /if \(!editing\) onEdit\(\)/);
  assert.match(team, /onEdit=\{\(\) => selectStep\("attendance"\)\}/);
});
