import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "vitest";
import { JUDGE_INSTRUCTIONS } from "../src/judge.ts";
import { SUMMARY_INSTRUCTIONS } from "../src/summary.ts";

// The review judge's system prompt is read from packages/core/skills/cv-draft/rules.md
// ("## Judge instructions"). Its hash is of the prompt as it was when it lived
// in judge.ts (2026-11-23). A change to the judge text fails here on purpose:
// run `npm run cv:review-eval` and compare it with the last run, then put the
// new hash here.
const JUDGE_SHA256 = "c3040cc96ab18af6a3563bfcb2086d3e78a96d9c1be7990f57480b5296bc27c3";
// The CV summary writer's system prompt is read from packages/core/skills/cv-draft/rules.md
// ("## Summary writer instructions"), first written 2026-12-08. A change fails
// here on purpose: write the Summary for a few saved jobs with it
// (`npm run cv -- draft summary <JOB-id>`), compare, then put the new hash here.
const SUMMARY_SHA256 = "aeada7d7821414c9aa5bc16774d075e1c2597409ad73ec6079fa087f7bc55e26";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

test("the CV judge's system prompt is unchanged", () => {
  assert.equal(sha256(JUDGE_INSTRUCTIONS), JUDGE_SHA256);
});

test("the CV summary writer's system prompt is unchanged", () => {
  assert.equal(sha256(SUMMARY_INSTRUCTIONS), SUMMARY_SHA256);
});
