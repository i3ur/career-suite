import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { cvDraftId, cvsDir, dataFolder, dataRootOf, isSetupId, jobsDir, readDraft, readJob, readSetup, readVersion, readVersionedBank, renderInput } from "@career/core";
import { critiqueCv, critiqueMarkdown, type Critique } from "./critique.ts";
import { loadCvModelSettings } from "./model-settings.ts";
import type { DraftDeps } from "./draft.ts";
import { allLines, loadSaved, plan } from "./v3/draft.ts";
import { historicalV3 } from "./v3/history.ts";
import { identifies } from "./v3/evidence.ts";
import { locations } from "./v3/store.ts";

/**
 * One on-demand critique (roadmap 1.10), shared by `npm run cv:critique` and
 * `npm run cv -- critique`. Never called by review, approve or export.
 *
 * A JOB-… or SETUP-… target reads the draft (or, with `revision`, an approved
 * version) and writes cvs/critiques/CRITIQUE-<id>-r<n>.md. A Markdown file
 * needs `posting`; its report is written to `out`, or only returned.
 */
export type CritiqueOptions = {
  target: string;
  revision?: number;
  /** A posting file. */
  posting?: string;
  title?: string;
  model?: string;
  effort?: string;
  out?: string;
  cvsDir?: string;
  jobsDir?: string;
  today?: string;
  /** Called before the model call, with the CV id and model. */
  onStart?: (cv: string, model: string) => void;
  /** Tests pass a fake. */
  critique?: typeof critiqueCv;
};

export type CritiqueRun = { critique: Critique; report: string; out?: string };

export async function runCritique(o: CritiqueOptions): Promise<CritiqueRun> {
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const cvs = o.cvsDir ?? cvsDir();
  const settings = loadCvModelSettings(dataRootOf(cvs)).resolve("cv.critique", o);
  const jobs = o.jobsDir ?? jobsDir();
  const root = dataRootOf(cvs);

  let cv: string;
  let posting: string | undefined = o.posting && readFileSync(o.posting, "utf8");
  let about: { cv: string; job: string; revision?: number };
  let jobTitle: string | undefined = o.title;
  let out: string | undefined = o.out;
  let isolated = false;

  if (existsSync(o.target)) {
    cv = readFileSync(o.target, "utf8");
    if (!posting) throw new Error("A CV file needs --posting <file> with the job posting.");
    about = { cv: basename(o.target), job: basename(o.posting!) };
  } else {
    const bankPath = dataFolder(root).bank;
    const selected = existsSync(bankPath) ? readVersionedBank(bankPath) : undefined;
    if (selected?.format === "evidence-bank/3") {
      isolated = true;
      const deps: DraftDeps = { cvsDir: () => cvs, jobsDir: () => jobs, fitsDir: () => dataFolder(root).fits,
        readBank: () => { throw new Error("v3 critique uses the selected bank."); }, today: () => today };
      const history = o.revision ? historicalV3(o.target, o.revision, deps) : undefined;
      const draft = history?.version.draft ?? loadSaved(o.target, deps);
      if (!draft) throw new Error("No saved v3 Draft for " + o.target);
      const p = plan(o.target, draft, selected.bank, deps);
      const identity = identifies(selected.bank);
      const visible = (text: string, claims: string[]) => !identity(text) &&
        claims.length > 0 && claims.every(key => p.facts.has(key));
      // The model never gets the Person name or contacts, so a fixed marker replaces the header.
      const role = (id: string) => allLines(draft).find(l => l.at === "role." + id);
      const cleaned = { ...draft, header: [{ text: "Candidate", claims: [] }],
        headline: visible(draft.headline, draft.headlineCitations ?? []) ? draft.headline : "",
        descriptor: visible(draft.descriptor, draft.descriptorCitations ?? []) ? draft.descriptor : "",
        summary: draft.summary.filter(l => visible(l.text, l.claims)), skills: draft.skills.filter(l => visible(l.text, l.claims)),
        education: draft.education.filter(l => visible(l.text, l.claims)), languages: draft.languages.filter(l => visible(l.text, l.claims)),
        roles: draft.roles.filter(r => { const line = role(r.role); return line && visible(line.text, line.claims); })
          .map(r => ({ ...r, bullets: r.bullets.filter(l => visible(l.text, l.claims)) })),
        projects: draft.projects?.filter(p => visible(p.name + " " + p.dates, p.claims ?? []))
          .map(p => ({ ...p, bullets: p.bullets.filter(l => visible(l.text, l.claims)) })),
      };
      cv = renderInput(cleaned, { citations: false, omitEmpty: true });
      posting ??= p.source.job?.posting ?? "Generic CV for " + p.source.title;
      jobTitle ??= p.source.job?.title ?? p.source.title;
      if (identity(posting) || identity(jobTitle)) throw new Error("Your name, contact details or a bank ID appear in the critique input.");
      about = { cv: draft.id, job: draft.job || draft.setup, revision: draft.revision };
      out ??= join(locations(deps).root, "critiques", "CRITIQUE-" + o.target + "-r" + draft.revision + ".md");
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
  }

  o.onStart?.(about.cv, settings.model);
  let critique: Critique;
  try { critique = await (o.critique ?? critiqueCv)({ cv, posting, ...settings, jobTitle, isolated }); }
  catch (error) {
    if (isolated) throw new Error("The CV critique model call failed.");
    throw error;
  }
  const report = critiqueMarkdown(critique, { ...about, date: today });
  if (out) {
    mkdirSync(join(out, ".."), { recursive: true });
    writeFileSync(out, report);
  }
  return { critique, report, ...(out ? { out } : {}) };
}
