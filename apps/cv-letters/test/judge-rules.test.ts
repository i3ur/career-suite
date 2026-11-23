import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "vitest";
import { JUDGE_INSTRUCTIONS } from "../src/judge.ts";
import { LETTER_JUDGE_INSTRUCTIONS } from "../src/letter.ts";

// The review judge's system prompt is read from packages/core/skills/cv-draft/rules.md
// ("## Judge instructions"); the letter judge's is derived from it in letter.ts.
// Both hashes are of the prompts as they were when they lived in judge.ts
// (2026-11-23). A change to the judge text fails here on purpose: run
// `npm run cv:review-eval` and compare it with the last run, then put the new
// hashes here.
const JUDGE_SHA256 = "c3040cc96ab18af6a3563bfcb2086d3e78a96d9c1be7990f57480b5296bc27c3";
const LETTER_JUDGE_SHA256 = "797d7dc616c257019fa19946c4532a324e69fb48ae66873ee9b7f414fb090af0";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

test("the CV judge's system prompt is unchanged", () => {
  assert.equal(sha256(JUDGE_INSTRUCTIONS), JUDGE_SHA256);
});

test("the letter judge's system prompt is unchanged", () => {
  assert.equal(sha256(LETTER_JUDGE_INSTRUCTIONS), LETTER_JUDGE_SHA256);
});
