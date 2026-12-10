import { expect, test } from "vitest";
import { scoreRow, table, totals } from "../eval/metrics.ts";

const checked = {
  report: { postingFound: true, summary: "", requirements: [] },
  issues: [{ requirement: "Go", problem: 'verdict "partial" had no valid claim; set to gap' }],
  stats: { requirements: 3, citations: 5, inventedCitations: 1 },
  usage: { inputTokens: 100, outputTokens: 10 },
};

const faithfulness = {
  lines: [
    { index: 0, verdict: "faithful" as const, issues: [], note: "" },
    { index: 1, verdict: "unfaithful" as const, issues: [{ type: "stronger_verb" as const, quote: "led", reason: "" }], note: "" },
    { index: 2, verdict: "faithful" as const, issues: [], note: "" },
  ],
};

const labels = [
  { requirement: "Go", kind: "must" as const },
  { requirement: "Rust", kind: "must" as const },
  { requirement: "Python", kind: "nice" as const },
];

const recall = {
  labels: [
    { index: 0, matched: [0], note: "" },
    { index: 1, matched: [], note: "" },
    { index: 2, matched: [1, 2], note: "" },
  ],
};

test("scores a posting", () => {
  const row = scoreRow({ posting: "p", group: "g", checked, ms: 2000, faithfulness, labels, recall });
  expect(row.invented).toBe(1);
  expect(row.downgraded).toBe(1);
  expect(row.faithful).toBe(2);
  expect(row.issues).toEqual({ stronger_verb: 1 });
  expect([row.found, row.labels, row.mustFound, row.mustLabels]).toEqual([2, 3, 1, 2]);
});

test("recall is not counted without a recall judgment", () => {
  const row = scoreRow({ posting: "p", group: "g", checked, labels });
  expect([row.found, row.labels]).toEqual([0, 0]);
});

test("totals add rows and the table shows rates", () => {
  const row = scoreRow({ posting: "p", group: "g", checked, ms: 2000, faithfulness, labels, recall });
  const total = totals([row, row]);
  expect(total.faithful).toBe(4);
  expect(total.issues).toEqual({ stronger_verb: 2 });
  const out = table([row, row]);
  expect(out).toMatch(/\| TOTAL .*\| 4\/6 \(67%\)/);
  expect(out).toMatch(/avg 2/);
});
