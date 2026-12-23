import { describe, expect, it } from "vitest";
import { renderMissingStages, renderReport, roleFamily, rowStage } from "../src/report.ts";
import type { TrackerRow } from "../src/tracker.ts";

const rows = (items: Record<string, unknown>[]) => items as unknown as TrackerRow[];

const ROWS = rows([
  { id: "a::staff", applied: true, role: "Staff Engineer", positioning: "POS-STAFF-TL", stage: "recruiter_call" },
  { id: "b::staff", applied: true, role: "Staff Engineer", positioning: "POS-STAFF-TL", stage: "no_response" },
  { id: "c::em", applied: true, role: "Engineering Manager", positioning: "POS-EM-TRACK", stage: "offer" },
  { id: "f::task", applied: true, role: "Senior Platform Engineer", positioning: "POS-STAFF-TL", stage: "assessment" },
  { id: "d::sr", applied: true, role: "Senior Backend Engineer", positioning: "", stage: "" },
  { id: "e::draft", applied: false, role: "Senior Draft Engineer", positioning: "", stage: "" },
]);

describe("report", () => {
  it("counts the Claims of progressed rows only", () => {
    const report = renderReport(
      rows([
        { id: "a", applied: true, role: "Staff", stage: "technical_interview", claim_ids: ["CLM-A-01", "CLM-B-01"] },
        { id: "b", applied: true, role: "Staff", stage: "assessment", claim_ids: ["CLM-A-01"] },
        { id: "c", applied: true, role: "Staff", stage: "screen_reject", claim_ids: ["CLM-C-01"] },
        { id: "d", applied: true, role: "Staff", stage: "offer" },
        { id: "e", applied: false, role: "Staff", stage: "offer", claim_ids: ["CLM-D-01"] },
      ]),
    );
    expect(report).toContain("progressed: 3; with claim IDs: 2; no claim IDs recorded: 1");
    expect(report).toContain("  CLM-A-01 | 2");
    expect(report).toContain("  CLM-B-01 | 1");
    expect(report).not.toContain("CLM-C-01");
    expect(report).not.toContain("CLM-D-01");
  });

  it("groups sent rows by archetype and score band", () => {
    const report = renderReport(
      rows([
        { id: "a", applied: true, stage: "assessment", archetype: "fullstack-product", fit_score: 90, rubric_score: 7.5 },
        { id: "b", applied: true, stage: "no_response", archetype: "fullstack-product", fit_score: 80, rubric_score: 5 },
        { id: "c", applied: true, stage: "no_response", fit_score: 60 },
        { id: "d", applied: true, stage: "no_response" },
        { id: "e", applied: false, stage: "", archetype: "unity", fit_score: 99 },
      ]),
    );
    expect(report).toContain("fullstack-product | 2 | 1/2 (50%)");
    expect(report).not.toContain("unity");
    expect(report).toContain("fit 85+ | 1 | 1/1 (100%)");
    expect(report).toContain("fit 75-84 | 1 | 0/1 (0%)");
    expect(report).toContain("fit under 75 | 1");
    expect(report).toContain("no score | 1");
    expect(report).toContain("rubric 7+ | 1");
    expect(report).toContain("rubric under 7 | 1");
  });

  it("finds role families by keyword", () => {
    expect(roleFamily("Engineering Manager")).toBe("management");
    expect(roleFamily("Principal Unity Developer")).toBe("staff+");
    expect(roleFamily("Senior Backend Engineer")).toBe("senior ic");
    expect(roleFamily("Gardener")).toBe("other");
  });

  it("counts a missing stage as unknown, not no_response", () => {
    expect(rowStage({ stage: "" } as TrackerRow)).toBe("unknown");
    expect(rowStage({} as TrackerRow)).toBe("unknown");
    const report = renderReport(ROWS);
    expect(report).toContain("sent: 5 (not sent, excluded: 1); with a stage: 4; unknown: 1");
    expect(report).toContain("POS-STAFF-TL | 3 | 2/3 (66%) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0");
    expect(report).toContain("POS-EM-TRACK | 1 | 1/1 (100%)");
    expect(report).toContain("(none recorded) | 1 | n/a");
  });

  it("excludes contradictory no_response records from the denominator and lists them for review", () => {
    const sent = rows([
      { id: "acme::lead", applied: true, stage: "no_response", stage_dates: { assessment: "2026-03-05" } },
      { id: "beta::lead", applied: true, stage: "screen_reject" },
    ]);
    expect(renderReport(sent)).toContain("(none recorded) | 2 | 1/1 (100%) | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1");
    expect(renderMissingStages(sent)).toContain("acme::lead");
  });

  it("--missing lists only sent rows without a stage", () => {
    const listing = renderMissingStages(ROWS);
    expect(listing).toContain("1 of 5 sent rows");
    expect(listing).toContain("d::sr");
    expect(listing).not.toContain("e::draft");
    expect(listing).not.toContain("a::staff");
  });
});
