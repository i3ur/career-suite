import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { dataRootOf, readJob } from "@career/core";
import { generateStructured } from "@career/gap-checker";
import { defaultCvDeps } from "../src/api.ts";
import { loadDraft, rewriteSummary } from "../src/draft.ts";
import { loadCvModelSettings, summarySettings } from "../src/model-settings.ts";
import { evaluateSummary } from "../src/summary-evaluation.ts";
import { reviewSavedDraft } from "../src/v3/models.ts";
import { syntheticCv } from "./synthetic.ts";

// Preview a prompt change on a temporary copy of the drafts, so no revision or user edit changes.
const { positionals, values } = parseArgs({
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
const synthetic = values.synthetic ? await syntheticCv() : undefined;
const ids = synthetic ? [synthetic.job] : positionals;
if (!ids.length) throw new Error("Pass one or more JOB ids, or --synthetic.");
const source = synthetic?.deps ?? defaultCvDeps;
const sourceRoot = dataRootOf(source.cvsDir());
const { resolve } = loadCvModelSettings(sourceRoot);
const { writer, editor } = summarySettings(resolve, values);
const evaluator = values.evaluate || values.evaluator !== undefined
  ? resolve("cv.summary.evaluator", { model: values.evaluator })
  : undefined;

const copy = mkdtempSync(join(tmpdir(), "career-cv-compare-"));
try {
  const cvs = join(copy, "cvs");
  mkdirSync(cvs);
  cpSync(join(source.cvsDir(), "v3"), join(cvs, "v3"), { recursive: true });
  const settings = join(sourceRoot, "models.toml");
  if (existsSync(settings)) cpSync(settings, join(copy, "models.toml"));
  // The writer's text, before the editor's pass.
  const outputs: { summary?: { text: string }[] }[] = [];
  const callModel: typeof generateStructured = async (options) => {
    const result = await generateStructured(options);
    outputs.push(result.output as (typeof outputs)[number]);
    return result;
  };
  const deps = { ...source, cvsDir: () => cvs, callModel };
  const joined = (lines: { text: string }[]) => lines.map((line) => line.text).join(" ");
  const words = (text: string) => text.match(/\S+/g)?.length ?? 0;
  for (const id of ids) {
    const before = loadDraft(id, deps);
    const job = readJob(id, deps.jobsDir());
    if (!before || !job) throw new Error(`Missing draft or job for ${id}`);
    outputs.length = 0;
    const after = await rewriteSummary(id, { model: values.model, effort: values.effort, revision: before.draft.revision }, deps);
    const written = joined(outputs[0]?.summary ?? []);
    const saved = joined(before.draft.summary);
    const generated = joined(after.draft.summary);
    const review = values.judge ? await reviewSavedDraft(id, { revision: after.draft.revision }, deps) : undefined;
    const evaluation = evaluator ? {
      model: evaluator.model,
      before: await evaluateSummary(job.posting, written, evaluator),
      after: await evaluateSummary(job.posting, generated, evaluator),
    } : undefined;
    console.log(JSON.stringify({
      id, settings: { writer, editor, evaluator }, saved, savedWords: words(saved), beforeEditing: written,
      headline: after.draft.headline, descriptor: after.draft.descriptor, summary: after.draft.summary,
      generatedWords: words(generated), review, evaluation,
    }));
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
