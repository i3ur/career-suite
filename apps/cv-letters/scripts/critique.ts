/**
 * On-demand CV critique (roadmap 1.10): how a CV reads to a recruiter for one
 * job, rule by rule (src/critique.ts). You run it when you want a second
 * opinion; nothing in the drafting flow calls it or blocks on it.
 *
 *   npm run cv:critique -- <JOB-… | SETUP-…> [--revision N] [--model ID]
 *   npm run cv:critique -- <file.md> --posting <posting.md> [--title TEXT] [--out FILE]
 *
 * --title is the job title for the headline-level check (T1); it defaults to
 * the job's or setup's title, or the posting's first line.
 *
 * With a job or setup id it reads the draft (or, with --revision, an approved
 * version) from the data folder and writes cvs/critiques/CRITIQUE-<id>-r<n>.md.
 * With a file it prints the report, or writes it to --out. A generic CV has
 * no posting: it is judged against the setup's title unless --posting is given.
 * The model call goes the way Gap Checker's does (GAP_MODE).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { cvDraftId, cvsDir, isSetupId, readDraft, readJob, readSetup, readVersion, renderInput } from "@career/core";
import { isModelId } from "@career/gap-checker";
import { critiqueCv, critiqueMarkdown, PART_NAMES, PARTS } from "../src/critique.ts";
import { reviewModel } from "../src/review.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    revision: { type: "string" },
    posting: { type: "string" },
    title: { type: "string" },
    model: { type: "string" },
    out: { type: "string" },
  },
});
const target = positionals[0];
if (!target) {
  console.error("Usage: npm run cv:critique -- <JOB-… | SETUP-… | file.md> [--revision N] [--posting FILE] [--title TEXT] [--model ID] [--out FILE]");
  process.exit(2);
}
const model = values.model ?? reviewModel();
if (!isModelId(model)) throw new Error(`--model must be a known model id, got ${model}`);
const today = new Date().toISOString().slice(0, 10);

let cv: string;
let posting: string | undefined = values.posting && readFileSync(values.posting, "utf8");
let about: { cv: string; job: string; revision?: number };
let jobTitle: string | undefined = values.title;
let out: string | undefined = values.out;

if (existsSync(target)) {
  cv = readFileSync(target, "utf8");
  if (!posting) throw new Error("A CV file needs --posting <file> with the job posting.");
  about = { cv: basename(target), job: basename(values.posting!) };
} else {
  const draft = values.revision
    ? readVersion(cvDraftId(target), Number(values.revision))?.draft
    : readDraft(target);
  if (!draft) throw new Error(values.revision ? `No approved revision ${values.revision} of ${target}.` : `No draft for ${target} in ${cvsDir()}.`);
  cv = renderInput(draft);
  if (!posting) {
    if (isSetupId(target)) {
      const setup = readSetup(target);
      jobTitle ??= setup?.title;
      posting = `A generic CV, not for one posting: judge it as a CV for a typical "${setup?.title ?? target}" role. Rules about the posting's must-haves and domain score 2 unless the CV is off target for that role.`;
    } else {
      const job = readJob(draft.job);
      if (!job) throw new Error(`The draft's job ${draft.job} is not saved.`);
      jobTitle ??= job.title;
      posting = `${job.title}${job.company ? ` at ${job.company}` : ""}\n\n${job.posting}`;
    }
  }
  about = { cv: draft.id, job: draft.job || draft.setup, revision: draft.revision };
  out ??= join(cvsDir(), "critiques", `CRITIQUE-${target}-r${draft.revision}.md`);
}

console.error(`Critiquing ${about.cv} with ${model} …`);
const critique = await critiqueCv({ cv, posting, model, jobTitle });
const report = critiqueMarkdown(critique, { ...about, date: today });
if (out) {
  mkdirSync(join(out, ".."), { recursive: true });
  writeFileSync(out, report);
  console.log(`Score ${critique.score}/10${critique.capped ? " (capped: spelling or grammar)" : ""}`);
  for (const part of PARTS) console.log(`- ${PART_NAMES[part]}: ${critique.scores[part]} (judge ${critique.ratings[part]})`);
  console.log("Fix first:");
  critique.fixes.forEach((f, i) => console.log(`${i + 1}. ${f}`));
  console.log(`Report: ${out}`);
} else {
  process.stdout.write(report);
}
