import { readDraft, readFit, readJob, summaryCitable } from "@career/core";
import { parseArgs } from "node:util";
import { defaultCvDeps as deps } from "../src/api.ts";
import { judgeDraft } from "../src/judge.ts";
import { loadCvModelSettings, summarySettings } from "../src/model-settings.ts";
import { evaluateSummary } from "../src/summary-evaluation.ts";
import { draftSummaryText, editSummaryText } from "../src/summary.ts";

// Preview a prompt change without writing revisions or replacing user edits.
const { positionals: ids, values } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string" },
    effort: { type: "string" },
    judge: { type: "boolean" },
    evaluate: { type: "boolean" },
    evaluator: { type: "string" },
    synthetic: { type: "boolean" },
  },
});
if (values.synthetic) {
  const { rehearse } = await import("./rehearse-v3.ts");
  await rehearse({ phase: "summary", model: values.model ?? "claude-sonnet-5-5" });
  process.exit(process.exitCode ?? 0);
}
if (!ids.length) throw new Error("Pass one or more JOB ids.");
const { resolve, hasFile } = loadCvModelSettings();
const { writer, editor } = summarySettings(resolve, values);
const evaluator = values.evaluate || values.evaluator !== undefined
  ? resolve("cv.summary.evaluator", { model: values.evaluator })
  : undefined;
const judge = values.judge
  ? hasFile ? resolve("cv.review") : { model: writer.model, effort: "medium" as const }
  : undefined;
const bank = deps.readBank();
const allowed = summaryCitable(bank);
for (const id of ids) {
  const draft = readDraft(id, deps.cvsDir());
  const fit = readFit(id, deps.fitsDir());
  const job = readJob(id, deps.jobsDir());
  if (!draft || !fit || !job) throw new Error(`Missing draft, fit or job for ${id}`);
  const input = { draft, fit, job };
  const first = await draftSummaryText(input, bank, writer);
  const result = await editSummaryText(input, bank, editor, first);
  const saved = draft.summary.map(line => line.text).join(" ");
  const generated = result.summary.map(line => line.text).join(" ");
  const words = (text: string) => text.match(/\S+/g)?.length ?? 0;
  const citationIssues = result.summary.flatMap(({ cites }, index) =>
    cites.length && cites.every(id => allowed.has(id)) ? [] : [index + 1],
  );
  const before = first.summary.map(line => line.text).join(" ");
  const evaluation = evaluator ? {
    model: evaluator.model,
    before: await evaluateSummary(job.posting, before, evaluator),
    after: await evaluateSummary(job.posting, generated, evaluator),
  } : undefined;
  const review = judge ? await judgeDraft({
    ...draft, header: [], skills: [], education: [], languages: [], roles: [], projects: [],
    summary: result.summary.map(({ text, cites }) => ({ text, claims: cites })),
  }, bank, judge.model, judge.effort) : undefined;
  console.log(JSON.stringify({
    id, model: result.model ?? editor.model, settings: { writer, editor, judge, evaluator }, saved, savedWords: words(saved),
    beforeEditing: first.summary, supporting: first.supporting_cites,
    summary: result.summary, generatedWords: words(generated), citationIssues, review, evaluation,
  }));
}
