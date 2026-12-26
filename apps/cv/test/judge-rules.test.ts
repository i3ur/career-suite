import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { EDITOR_INSTRUCTIONS, JUDGE_INSTRUCTIONS, SUMMARY_INSTRUCTIONS } from "../src/v3/models.ts";

/**
 * The Judge's and the Summary's system prompts are read from
 * packages/core/skills/cv-draft/rules.md. A change fails here on purpose: run
 * `npm run cv:review-eval` for the Judge and
 * `apps/cv/scripts/compare-summary.ts --judge` for the Summary, compare with
 * the last run, then put the new hash here.
 */
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

test.each([
  ["Summary writer", SUMMARY_INSTRUCTIONS, "65800c9f51893092bb97687ed4b86a1574909641f2106b97b7cdea441e5d3237"],
  ["Summary editor", EDITOR_INSTRUCTIONS, "5336189fa491514d56d969e002e61d804b48a84ccbd02132c9ed121ca2bcff90"],
  ["Judge", JUDGE_INSTRUCTIONS, "bb8147f7c2219642c2e8c74339f06c1bfcb76c0f2eede59b66706dc7842a7dd5"],
])("the CV %s's system prompt is unchanged", (_name, prompt, hash) => {
  expect(sha256(prompt)).toBe(hash);
});
