/**
 * Roadmap 1.10's check: the on-demand critique against your own ratings.
 * Reads Career Tracker's `evals/critique.toml` (your 0-10 rating and comment
 * per CV, and per part when you gave one), critiques each CV against its
 * posting and compares.
 *
 *   npm run cv:critique-eval -- --synthetic [--model ID]   one critique of a synthetic CV, without your ratings
 *   npm run cv:critique-eval -- [--case TEXT] [--model ID] [--jobs N] [--save FILE] [--career-tracker DIR]
 *
 * Prints per case: your rating, the rule score, the judge's own weighted
 * rating, and per part where you rated parts; then mean absolute error and
 * rank correlation. --save writes every critique as JSON. One model call per
 * case (GPT through Codex CLI, Claude through GAP_MODE). Writes nothing in the data folder. Not part of `npm run check`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isStructuredModel } from "@career/gap-checker";
import { critiqueCv, PART_WEIGHTS, PARTS, type Critique, type Part } from "../src/critique.ts";
import { runCritique } from "../src/critique-run.ts";
import { syntheticCv } from "./synthetic.ts";

const { values } = parseArgs({
  options: {
    case: { type: "string" },
    model: { type: "string", default: "claude-opus-5-5" },
    jobs: { type: "string", default: "3" },
    save: { type: "string" },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
    synthetic: { type: "boolean", default: false },
  },
});
if (!isStructuredModel(values.model)) throw new Error(`--model must be a known model id, got ${values.model}`);
const model = values.model;
if (values.synthetic) {
  const { job } = await syntheticCv();
  const { critique, out } = await runCritique({ target: job, model });
  console.log(JSON.stringify({ score: critique.score, rules: critique.rules.length, report: out }));
  process.exit(0);
}
const evals = join(values["career-tracker"]!, "evals");

type Case = { id: string; cv: string; posting: string; rating: number; comment: string; sections?: Partial<Record<Part, number>> };
const toml = (file: string) =>
  JSON.parse(execFileSync("python3", ["-c", "import json,sys,tomllib; print(json.dumps(tomllib.load(open(sys.argv[1],'rb'))))", file], { encoding: "utf8" }));
const cases: Case[] = (toml(join(evals, "critique.toml")).case as Case[]).filter((c) => !values.case || c.id.includes(values.case));

const judgeOverall = (c: Critique) => Math.round(PARTS.reduce((s, p) => s + PART_WEIGHTS[p] * c.ratings[p], 0) * 10) / 10;

async function pool<T, R>(items: T[], n: number, run: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i]!);
      }
    }),
  );
  return out;
}

const results = await pool(cases, Number(values.jobs), async (c) => {
  const critique = await critiqueCv({
    cv: readFileSync(join(evals, c.cv), "utf8"),
    posting: readFileSync(join(evals, c.posting), "utf8"),
    model,
  });
  console.error(`done ${c.id}: ${critique.score}`);
  return { case: c, critique };
});

// Spearman rank correlation, ties ranked by their mean.
function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) r[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
function spearman(a: number[], b: number[]): number {
  const ra = ranks(a);
  const rb = ranks(b);
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const ma = mean(ra);
  const mb = mean(rb);
  const cov = ra.reduce((s, x, i) => s + (x - ma) * (rb[i]! - mb), 0);
  const va = Math.sqrt(ra.reduce((s, x) => s + (x - ma) ** 2, 0));
  const vb = Math.sqrt(rb.reduce((s, x) => s + (x - mb) ** 2, 0));
  return va && vb ? cov / (va * vb) : 0;
}
const mae = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]!), 0) / a.length;
const f = (n: number) => n.toFixed(1);

console.log(`| Case | You | Rules | Judge | ${PARTS.join(" | ")} |`);
console.log(`| --- | --- | --- | --- | ${PARTS.map(() => "---").join(" | ")} |`);
for (const { case: c, critique } of results) {
  const parts = PARTS.map((p) => {
    const yours = c.sections?.[p];
    return `${critique.scores[p]}/${critique.ratings[p]}${yours !== undefined ? ` (you ${yours})` : ""}`;
  });
  console.log(`| ${c.id} | ${c.rating} | ${critique.score} | ${judgeOverall(critique)} | ${parts.join(" | ")} |`);
}
console.log("\nParts: rules score / judge rating, out of 10.\n");

const yours = results.map((r) => r.case.rating);
const rules = results.map((r) => r.critique.score);
const judge = results.map((r) => judgeOverall(r.critique));
console.log(`Overall, rules: mean error ${f(mae(rules, yours))}, worst ${f(Math.max(...rules.map((x, i) => Math.abs(x - yours[i]!))))}, rank correlation ${spearman(rules, yours).toFixed(2)}`);
console.log(`Overall, judge: mean error ${f(mae(judge, yours))}, worst ${f(Math.max(...judge.map((x, i) => Math.abs(x - yours[i]!))))}, rank correlation ${spearman(judge, yours).toFixed(2)}`);
console.log(`Spread: yours ${f(Math.max(...yours) - Math.min(...yours))}, rules ${f(Math.max(...rules) - Math.min(...rules))}, judge ${f(Math.max(...judge) - Math.min(...judge))}`);

for (const part of PARTS) {
  const rated = results.filter((r) => r.case.sections?.[part] !== undefined);
  if (!rated.length) continue;
  const you = rated.map((r) => r.case.sections![part]!);
  console.log(
    `Part ${part} (${rated.length} rated): rules error ${f(mae(rated.map((r) => r.critique.scores[part]), you))}, judge error ${f(mae(rated.map((r) => r.critique.ratings[part]), you))}`,
  );
}

console.log("\nYour words beside the critique's first fixes:");
for (const { case: c, critique } of results) {
  console.log(`\n${c.id} (you ${c.rating}: ${c.comment})`);
  critique.fixes.forEach((fix, i) => console.log(`  ${i + 1}. ${fix}`));
}

if (values.save) writeFileSync(values.save, JSON.stringify(results, null, 2));
