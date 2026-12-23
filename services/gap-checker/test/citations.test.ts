import { expect, test } from "vitest";
import type { GapBank } from "../src/bank.ts";
import { checkCitations } from "../src/citations.ts";
import type { Report } from "../src/report.ts";

const bank: GapBank = {
  claims: [{ id: "CLM-NODE-01", statement: "Used Node.js.", wording: [] }],
  roles: [],
};
const line = { requirement: "Node.js", kind: "must" as const, verdict: "strong" as const, reasoning: "", claimIds: ["CLM-NODE-01"] };
const report = (requirements: Report["requirements"]): Report => ({ postingFound: true, summary: "", fewRequirements: false, context: [], requirements });

test("keeps known claims", () => {
  const checked = checkCitations(report([line]), bank);
  expect(checked.stats).toEqual({ requirements: 1, citations: 1, inventedCitations: 0 });
  expect(checked.issues).toEqual([]);
});

test("removes invented claim ids", () => {
  const checked = checkCitations(report([{ ...line, claimIds: ["CLM-NODE-01", "CLM-MADE-UP-01"] }]), bank);
  expect(checked.report.requirements[0]!.claimIds).toEqual(["CLM-NODE-01"]);
  expect(checked.stats.inventedCitations).toBe(1);
  expect(checked.issues[0]!.problem).toBe("cited unknown claim CLM-MADE-UP-01");
});

test("a strong line with no valid claim drops to gap", () => {
  const checked = checkCitations(report([{ ...line, claimIds: ["CLM-MADE-UP-01"] }]), bank);
  expect(checked.report.requirements[0]!.verdict).toBe("gap");
});

test("a v2 gap keeps the model's reasoning", () => {
  const checked = checkCitations(report([{ ...line, verdict: "gap", reasoning: "No claim shows it.", claimIds: [] }]), bank);
  expect(checked.report.requirements[0]!.reasoning).toBe("No claim shows it.");
});
