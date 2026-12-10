import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { cvDraftId, cvLettersFolder, cvsDir, dataFolder, dataRootOf, isSetupId, jobsDir, readDraft, readJob, readSetup, readVersion, renderInput } from "@career/core";
import { isModelId } from "@career/gap-checker";
import { critiqueCv, critiqueMarkdown, type Critique } from "./critique.ts";
import { FEEDBACK_VERSION, feedbackCv, feedbackMarkdown, readFeedback, type Feedback } from "./feedback.ts";
import { reviewModel } from "./review.ts";

/**
 * One on-demand critique (roadmap 1.10), shared by `npm run cv:critique` and
 * `npm run cv -- critique`. Never called by review, approve or export.
 *
 * A JOB-… or SETUP-… target reads the draft (or, with `revision`, an approved
 * version) and writes cvs/critiques/CRITIQUE-<id>-r<n>.md. A Markdown file
 * needs `posting`; its report is written to `out`, or only returned.
 *
 * After the rules, a second model call checks the CV against the employer
 * feedback doc (feedback.ts), unless `noFeedback` or the doc has no items.
 */
export type CritiqueOptions = {
  target: string;
  revision?: number;
  /** A posting file. */
  posting?: string;
  title?: string;
  model?: string;
  out?: string;
  cvsDir?: string;
  jobsDir?: string;
  today?: string;
  /** Called before the model call, with the CV id and model. */
  onStart?: (cv: string, model: string) => void;
  /** The CV feedback doc; defaults to cv-letters/cv-feedback.md next to the cvs folder. */
  feedbackFile?: string;
  /** Skip the employer feedback pass. */
  noFeedback?: boolean;
  /** Tests pass fakes. */
  critique?: typeof critiqueCv;
  feedback?: typeof feedbackCv;
};

export type CritiqueRun = { critique: Critique; feedback: Feedback | { skipped: string }; report: string; out?: string };

export function feedbackFile(cvs: string): string {
  return cvLettersFolder(dataFolder(dataRootOf(cvs)).cvLetters).feedback;
}

export async function runCritique(o: CritiqueOptions): Promise<CritiqueRun> {
  const model = o.model ?? reviewModel();
  if (!isModelId(model)) throw new Error(`--model must be a known model id, got ${model}`);
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const cvs = o.cvsDir ?? cvsDir();
  const jobs = o.jobsDir ?? jobsDir();

  let cv: string;
  let posting: string | undefined = o.posting && readFileSync(o.posting, "utf8");
  let about: { cv: string; job: string; revision?: number };
  let jobTitle: string | undefined = o.title;
  let out: string | undefined = o.out;

  if (existsSync(o.target)) {
    cv = readFileSync(o.target, "utf8");
    if (!posting) throw new Error("A CV file needs --posting <file> with the job posting.");
    about = { cv: basename(o.target), job: basename(o.posting!) };
  } else {
    const draft = o.revision ? readVersion(cvDraftId(o.target), o.revision, cvs)?.draft : readDraft(o.target, cvs);
    if (!draft) throw new Error(o.revision ? `No approved revision ${o.revision} of ${o.target}.` : `No draft for ${o.target} in ${cvs}.`);
    cv = renderInput(draft);
    if (!posting) {
      if (isSetupId(o.target)) {
        const setup = readSetup(o.target, cvs);
        jobTitle ??= setup?.title;
        posting = `A generic CV, not for one posting: judge it as a CV for a typical "${setup?.title ?? o.target}" role. Rules about the posting's must-haves and domain score 2 unless the CV is off target for that role.`;
      } else {
        const job = readJob(draft.job, jobs);
        if (!job) throw new Error(`The draft's job ${draft.job} is not saved.`);
        jobTitle ??= job.title;
        posting = `${job.title}${job.company ? ` at ${job.company}` : ""}\n\n${job.posting}`;
      }
    }
    about = { cv: draft.id, job: draft.job || draft.setup, revision: draft.revision };
    out ??= join(cvs, "critiques", `CRITIQUE-${o.target}-r${draft.revision}.md`);
  }

  o.onStart?.(about.cv, model);
  const critique = await (o.critique ?? critiqueCv)({ cv, posting, model, jobTitle });
  let feedback: Feedback | { skipped: string };
  if (o.noFeedback) feedback = { skipped: "--no-feedback" };
  else {
    const items = readFeedback(o.feedbackFile ?? feedbackFile(cvs));
    feedback = items.length ? await (o.feedback ?? feedbackCv)({ cv, posting, items, model }) : { skipped: "the CV feedback doc (cv-letters/cv-feedback.md) has no items" };
  }
  const report = critiqueMarkdown(critique, { ...about, date: today }, {
    front: "skipped" in feedback ? [] : [`feedback: ${FEEDBACK_VERSION}`],
    sections: feedbackMarkdown(feedback),
  });
  if (out) {
    mkdirSync(join(out, ".."), { recursive: true });
    writeFileSync(out, report);
  }
  return { critique, feedback, report, ...(out ? { out } : {}) };
}
