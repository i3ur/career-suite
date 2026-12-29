import { expect, test } from "vitest";
import { assertComplete, faithfulnessCall, inputHash, recallCall, type Faithfulness } from "../eval/judges.ts";
import { bankFields, isLinked, scoreRow, table, totals } from "../eval/metrics.ts";

const checked = {
  report: {
    postingFound: true,
    summary: "",
    fewRequirements: false,
    // Three rated lines (0-2), then one context line (3).
    requirements: ["Go", "Python", "Java"].map((requirement) => ({
      requirement, kind: "must" as const, verdict: "partial" as const, reasoning: "", claimIds: ["E1"],
    })),
    context: [{ item: "Rust services", kind: "duty" as const }],
  },
  issues: [{ requirement: "Go", problem: 'verdict "partial" had no valid claim; set to gap' }],
  stats: { requirements: 3, citations: 5, inventedCitations: 1 },
  usage: { inputTokens: 100, outputTokens: 10 },
};

const faithfulness: Faithfulness = {
  lines: [
    { index: 0, verdict: "faithful", issues: [], note: "" },
    { index: 1, verdict: "unfaithful", issues: [{ type: "stronger_verb", quote: "led", reason: "", backing: [] }], note: "" },
    { index: 2, verdict: "faithful", issues: [], note: "" },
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

// G1 is a Claim in role G9; G2 is another Claim in the same role; G1 also names product G3.
const field = (label: string, group: string, links: [string, string][] = [], paths: string[][] = []) =>
  `[${label}] ${JSON.stringify({ group, kind: "contribution", field: "body", value: "", validity: "applicable", links, routes: [{ name: "role", status: "resolved", paths }] })}`;
const rendered = [
  field("E1", "G1", [["product", "G3"]], [["G9"]]),
  field("E2", "G1"),
  field("E3", "G3"),
  field("E4", "G2", [], [["G9"]]),
  field("E9", "G9"),
].join("\n");

test("a fact is linked through the cited record or what it points to, never backwards", () => {
  const fields = bankFields(rendered);
  expect(isLinked(["E1"], ["E2"], fields)).toBe(true); // same record
  expect(isLinked(["E1"], ["E3"], fields)).toBe(true); // link
  expect(isLinked(["E1"], ["E9"], fields)).toBe(true); // route
  expect(isLinked(["E1"], ["E4"], fields)).toBe(false); // only shares the role
  expect(isLinked(["E9"], ["E1"], fields)).toBe(false); // the cited role is pointed to
  expect(isLinked(["E1"], ["E2", "E4"], fields)).toBe(false); // one part is not linked
  expect(isLinked(["E1"], [], fields)).toBe(false);
  expect(isLinked(["E1"], ["E77"], fields)).toBe(false);
});

const flagged = (type: "uncited_fact" | "stronger_verb", backing: string[]) => ({ type, quote: "", reason: "", backing });
const judgedLine = (...issues: Faithfulness["lines"][number]["issues"]): Faithfulness => ({
  lines: [{ index: 0, verdict: "unfaithful", issues, note: "" }],
});
const score = (f: Faithfulness) => scoreRow({ posting: "p", group: "g", checked, faithfulness: f, bank: rendered });

test("a linked fact is counted apart and leaves the line faithful", () => {
  const row = score(judgedLine(flagged("uncited_fact", ["E3"])));
  expect([row.faithful, row.linked, row.issues]).toEqual([1, 1, {}]);
});

test("an unlinked fact, and any other issue, still makes the line unfaithful", () => {
  const unlinked = score(judgedLine(flagged("uncited_fact", ["E4"])));
  expect([unlinked.faithful, unlinked.linked, unlinked.issues]).toEqual([0, 0, { uncited_fact: 1 }]);
  const both = score(judgedLine(flagged("uncited_fact", ["E3"]), flagged("stronger_verb", ["E3"])));
  expect([both.faithful, both.linked, both.issues]).toEqual([0, 1, { stronger_verb: 1 }]);
});

test("a requirement found only in context is a miss", () => {
  const inContext = { labels: [recall.labels[0]!, { index: 1, matched: [3], note: "" }, { index: 2, matched: [3], note: "" }] };
  const row = scoreRow({ posting: "p", group: "g", checked, labels, recall: inContext });
  expect([row.found, row.labels, row.mustFound]).toEqual([1, 3, 1]);
});

test("duties count apart, and a duty rated as a requirement is shown", () => {
  const withDuty = [labels[0]!, { requirement: "Build Rust services", kind: "duty" as const }];
  const row = (matched: number[]) => {
    const r = scoreRow({ posting: "p", group: "g", checked, labels: withDuty, recall: { labels: [recall.labels[0]!, { index: 1, matched, note: "" }] } });
    return [r.labels, r.found, r.duties, r.dutiesFound, r.dutiesRated];
  };
  expect(row([3])).toEqual([1, 1, 1, 1, 0]);
  expect(row([1])).toEqual([1, 1, 1, 1, 1]);
  expect(row([])).toEqual([1, 1, 1, 0, 0]);
  // Line 0 covers the Go requirement, so rating it is right.
  expect(row([0, 3])).toEqual([1, 1, 1, 1, 0]);
});

test("the judge must answer once for each line, with a verdict that matches its issues", () => {
  expect(() => assertComplete([{ index: 0 }, { index: 1 }], 2)).not.toThrow();
  expect(() => assertComplete([{ index: 0 }], 2)).toThrow(/did not answer/);
  expect(() => assertComplete([{ index: 0 }, { index: 0 }], 2)).toThrow(/did not answer/);
  expect(() => assertComplete([{ index: 1 }, { index: 2 }], 2)).toThrow(/did not answer/);
  const call = faithfulnessCall({ facts: [], rendered }, checked.report);
  expect(() => call.check(faithfulness)).not.toThrow();
  expect(() => call.check({ lines: faithfulness.lines.map((l) => ({ ...l, verdict: "faithful" as const })) })).toThrow(/does not match/);
});

test("a changed rule, report or label list gets a new judgment", () => {
  const call = recallCall(labels, checked.report);
  expect(inputHash(recallCall(labels, checked.report))).toBe(inputHash(call));
  expect(inputHash({ ...call, system: call.system + " One more rule." })).not.toBe(inputHash(call));
  expect(inputHash(recallCall(labels.slice(1), checked.report))).not.toBe(inputHash(call));
  expect(inputHash(recallCall(labels, { ...checked.report, context: [] }))).not.toBe(inputHash(call));
});

test("missing judgments show in the table", () => {
  const row = scoreRow({ posting: "p", group: "g", checked, unjudged: 1 });
  expect(row.unjudged).toBe(1);
  expect(totals([row, row]).unjudged).toBe(2);
  expect(table([row])).toContain("unjudged");
});
