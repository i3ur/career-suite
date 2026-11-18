import assert from "node:assert/strict";
import { describe, expect, test } from "vitest";
import { fixedReportSchema, fromFixed, isStructuredOutputFailure, isTooShort, missingIds, type FixedRequirement } from "../src/report.ts";

const line = { requirement: "Go", kind: "must" as const, verdict: "gap" as const, reasoning: "", claimIds: [] };

test("a found posting with under 3 requirements is too short", () => {
  assert.equal(isTooShort({ postingFound: true, summary: "", fewRequirements: false, context: [], requirements: [line] }), true);
  assert.equal(isTooShort({ postingFound: true, summary: "", fewRequirements: false, context: [], requirements: [line, line, line] }), false);
});

test("a posting that states few requirements is not too short", () => {
  assert.equal(isTooShort({ postingFound: true, summary: "", fewRequirements: true, context: [], requirements: [line] }), false);
  assert.equal(isTooShort({ postingFound: true, summary: "", fewRequirements: true, context: [], requirements: [] }), false);
});

test("a non-posting is never too short", () => {
  assert.equal(isTooShort({ postingFound: false, summary: "", fewRequirements: false, context: [], requirements: [] }), false);
});

test("isStructuredOutputFailure spots the CLI's schema-retry error only", () => {
  assert.equal(isStructuredOutputFailure(new Error("claude CLI returned no report (error_max_structured_output_retries): x")), true);
  assert.equal(isStructuredOutputFailure(new Error("claude CLI exited with 1")), false);
});

describe("fixed requirement list", () => {
  const fixed: FixedRequirement[] = [
    { id: "R1", requirement: "Go", kind: "must" },
    { id: "R2", requirement: "Kubernetes", kind: "nice" },
  ];
  const line = (id: string) => ({ id, verdict: "gap" as const, reasoning: "No claim.", claimIds: [] });

  test("the schema only takes the list's ids", () => {
    const schema = fixedReportSchema(["R1", "R2"]);
    expect(schema.safeParse({ postingFound: true, summary: "s", fewRequirements: false, context: [], requirements: [line("R3")] }).success).toBe(false);
  });

  test("fromFixed keeps the list's wording and order; missingIds names the gaps", () => {
    const output = { postingFound: true, summary: "s", fewRequirements: false, context: [], requirements: [line("R2"), line("R1")] };
    expect(fromFixed(output, fixed).requirements.map((r) => [r.requirement, r.kind])).toEqual([["Go", "must"], ["Kubernetes", "nice"]]);
    expect(missingIds({ ...output, requirements: [line("R2")] }, fixed)).toEqual(["R1"]);
  });
});
