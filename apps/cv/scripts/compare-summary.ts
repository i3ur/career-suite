import { readDraft, readFit, readJob, summaryCitable } from "@career/core";
import { defaultCvDeps as deps } from "../src/api.ts";
import { judgeDraft } from "../src/judge.ts";
import { parseArgs } from "node:util";
import { isStructuredModel } from "@career/gap-checker";
import { evaluateSummary } from "../src/summary-evaluation.ts";
import { draftSummaryText, editSummaryText, summaryModel } from "../src/summary.ts";

// Preview a prompt change without writing revisions or replacing user edits.
const { positionals: ids, values: { judge, evaluator } } = parseArgs({
  allowPositionals: true, options: { judge: { type: "boolean" }, evaluator: { type: "string" } },
});
if (evaluator !== undefined && !isStructuredModel(evaluator)) throw new Error("Unknown evaluator model");
if (!ids.length) throw new Error("Pass one or more JOB ids.");
const bank = deps.readBank();
const allowed = summaryCitable(bank);
const model = summaryModel();
for (const id of ids) {
  const draft = readDraft(id, deps.cvsDir());
  const fit = readFit(id, deps.fitsDir());
  const job = readJob(id, deps.jobsDir());
  if (!draft || !fit || !job) throw new Error(`Missing draft, fit or job for ${id}`);
  const input = { draft, fit, job };
  const first = await draftSummaryText(input, bank, model);
  const result = await editSummaryText(input, bank, model, first);
  const saved = draft.summary.map(line => line.text).join(" ");
  const generated = result.summary.map(line => line.text).join(" ");
  const words = (text: string) => text.match(/\S+/g)?.length ?? 0;
  const citationIssues = result.summary.flatMap(({ cites }, index) =>
    cites.length && cites.every(id => allowed.has(id)) ? [] : [index + 1],
  );
  const before = first.summary.map(line => line.text).join(" ");
  const evaluation = evaluator ? {
    model: evaluator,
    before: await evaluateSummary(job.posting, before, evaluator),
    after: await evaluateSummary(job.posting, generated, evaluator),
  } : undefined;
  const review = judge ? await judgeDraft({
    ...draft, header: [], skills: [], education: [], languages: [], roles: [], projects: [],
    summary: result.summary.map(({ text, cites }) => ({ text, claims: cites })),
  }, bank, model) : undefined;
  console.log(JSON.stringify({
    id, model: result.model ?? model, saved, savedWords: words(saved),
    beforeEditing: first.summary, supporting: first.supporting_cites,
    summary: result.summary, generatedWords: words(generated), citationIssues, review, evaluation,
  }));
}
