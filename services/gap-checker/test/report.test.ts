import assert from "node:assert/strict";
import { test } from "vitest";
import { isStructuredOutputFailure, isTooShort } from "../src/report.ts";

const line = { requirement: "Go", kind: "must" as const, verdict: "gap" as const, reasoning: "", claimIds: [] };

test("a found posting with under 3 requirements is too short", () => {
  assert.equal(isTooShort({ postingFound: true, summary: "", requirements: [line] }), true);
  assert.equal(isTooShort({ postingFound: true, summary: "", requirements: [line, line, line] }), false);
});

test("a non-posting is never too short", () => {
  assert.equal(isTooShort({ postingFound: false, summary: "", requirements: [] }), false);
});

test("isStructuredOutputFailure spots the CLI's schema-retry error only", () => {
  assert.equal(isStructuredOutputFailure(new Error("claude CLI returned no report (error_max_structured_output_retries): x")), true);
  assert.equal(isStructuredOutputFailure(new Error("claude CLI exited with 1")), false);
});
