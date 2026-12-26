import { expect, test } from "vitest";
import { checkCitations } from "../src/citations.ts";
import type { Report } from "../src/report.ts";
import { GO_BANK as bank } from "./helpers.ts";

const line = { requirement: "Node.js", kind: "must" as const, verdict: "strong" as const, reasoning: "", claimIds: ["E1"] };
const report = (requirements: Report["requirements"]): Report => ({ postingFound: true, summary: "", fewRequirements: false, context: [], requirements });

test("keeps known evidence", () => {
  const checked = checkCitations(report([line]), bank);
  expect(checked.stats).toEqual({ requirements: 1, citations: 1, inventedCitations: 0 });
  expect(checked.issues).toEqual([]);
});

test("removes invented evidence labels", () => {
  const checked = checkCitations(report([{ ...line, claimIds: ["E1", "E99"] }]), bank);
  expect(checked.report.requirements[0]!.claimIds).toEqual(["E1"]);
  expect(checked.stats.inventedCitations).toBe(1);
  expect(checked.issues[0]!.problem).toBe("cited unknown evidence E99");
});

test("a strong line with no valid evidence drops to gap", () => {
  const checked = checkCitations(report([{ ...line, claimIds: ["E99"] }]), bank);
  expect(checked.report.requirements[0]!.verdict).toBe("gap");
});

test("a gap never keeps the model's reasoning", () => {
  const checked = checkCitations(report([{ ...line, verdict: "gap", reasoning: "You can't write Node.js.", claimIds: [] }]), bank);
  expect(checked.report.requirements[0]!.reasoning).toBe("The available evidence does not establish this requirement.");
});
