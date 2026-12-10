import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { GapError } from "@career/gap-checker";
import { defaultCvDeps, listJobs, listSetups, loadJobView, type CvDeps } from "./api.ts";
import { PART_NAMES, PARTS } from "./critique.ts";
import { runCritique, type CritiqueOptions } from "./critique-run.ts";
import type { Feedback } from "./feedback.ts";
import { addDraftClaim, createDraft, loadDraft, removeDraftClaim, rewriteSummary, saveDraft } from "./draft.ts";
import { exportedFile, exportSavedDraft } from "./export.ts";
import { decideLearn, listLearn } from "./learn.ts";
import {
  approveLetter,
  draftLetter,
  exportLetter,
  letterFile,
  letterVersionDownload,
  letterView,
  listMotivations,
  markLetterSent,
  reviewLetter,
  saveLetter,
  saveMotivation,
} from "./letter.ts";
import { approveDraft, listApplications, markSent, versionDownload } from "./lifecycle.ts";
import { draftNext, letterNext } from "./next.ts";
import { reviewSavedDraft } from "./review.ts";
import type { DraftEdit, DraftView, LearnResponse, LetterEdit, LetterView } from "./view.ts";

/**
 * npm run cv -- <command>: the CV app's actions without the page or the
 * server, for agents (skills). Each command calls the same function as its
 * route in api.ts, so the gates and messages are the app's. --json prints one
 * JSON value: the same one the page gets, plus `next` on draft and letter views.
 *
 * approve, sent, claim add and learn accept/decline are the user's own
 * decisions. They need --confirmed-by-user, and an agent passes it only after
 * the user said so in chat for that revision (or Claim, or proposal).
 */

type Values = {
  json: boolean;
  edit: boolean;
  relocation: boolean;
  replace: boolean;
  skeleton: boolean;
  "confirmed-by-user": boolean;
  "no-feedback": boolean;
  revision?: string;
  file?: string;
  text?: string;
  model?: string;
  template?: string;
  accept?: string[];
  application?: string;
  posting?: string;
  title?: string;
  out?: string;
};

export type CvCliDeps = CvDeps & { critique?: CritiqueOptions["critique"]; feedback?: CritiqueOptions["feedback"] };

type Io = { out: (s: string) => void; err: (s: string) => void };

type Ctx = { args: string[]; values: Values; deps: CvCliDeps; io: Io };

type Command = {
  /** The words before the arguments: "draft show". */
  name: string;
  args: string;
  /** What it does, one line. */
  about: string;
  /** api.ts routes it stands for ("GET /api/cv/jobs/:job/draft"); none for critique. */
  routes: string[];
  /** Writes into the data folder. */
  writes?: boolean;
  /** The user's own decision: needs --confirmed-by-user. */
  user?: boolean;
  /** Runs the command; returns the JSON value and the text lines. */
  run: (c: Ctx) => Promise<{ json: unknown; text: string[] }> | { json: unknown; text: string[] };
};

/** Commands in `npm run jobs` that cover the rest of the CV app's routes. */
export const JOBS_COMMANDS = [
  { name: "jobs save", routes: ["POST /api/cv/jobs"] },
  { name: "jobs check", routes: ["POST /api/cv/jobs/:job/check"] },
] as const;

const both = (method: string, tail: string) => [`${method} /api/cv/jobs/:job/${tail}`, `${method} /api/cv/setups/:setup/${tail}`];

function revision(v: Values): number | undefined {
  if (v.revision === undefined) return undefined;
  const n = Number(v.revision);
  if (!Number.isInteger(n) || n < 1) throw new GapError("--revision must be a revision number (1, 2, …).", 400);
  return n;
}

function format(value: string | undefined): "docx" | "pdf" {
  if (value !== "docx" && value !== "pdf") throw new GapError("Say docx or pdf.", 400);
  return value;
}

/** The edit file: the body the page sends to save, `{revision, draft}` or `{revision, letter}`. */
function readEdit(v: Values): Record<string, unknown> {
  if (!v.file) throw new GapError("Say which edit file: --file edit.json (make one with show --edit).", 400);
  let body: unknown;
  try {
    body = JSON.parse(readFileSync(v.file, "utf8"));
  } catch (e) {
    throw new GapError(`${v.file} is not a JSON edit file: ${(e as Error).message}`, 400);
  }
  if (!body || typeof body !== "object") throw new GapError(`${v.file} is not a JSON edit file.`, 400);
  const r = revision(v);
  return { ...(body as Record<string, unknown>), ...(r !== undefined ? { revision: r } : {}) };
}

const accepted = (v: Values) => (v.accept ?? []).flatMap((a) => a.split(",")).map((a) => a.trim()).filter(Boolean);

/** A draft as the save command takes it back. */
export function draftEdit(view: DraftView): { revision: number; draft: DraftEdit } {
  const d = view.draft;
  return {
    revision: d.revision,
    draft: {
      headline: d.headline,
      descriptor: d.descriptor,
      header: d.header,
      summary: d.summary,
      skills: d.skills,
      roles: Object.fromEntries(d.roles.map((r) => [r.role, r.bullets])),
      projects: d.projects ?? [],
      condensed: d.condensed ?? [],
      education: d.education,
      languages: d.languages,
    },
  };
}

export function letterEdit(view: LetterView): { revision: number; letter: LetterEdit } {
  if (!view.letter) throw new GapError("This job has no letter yet.", 404);
  return { revision: view.letter.revision, letter: { header: view.letter.header, body: view.letter.body } };
}

function draftResult(view: DraftView, done?: string) {
  const next = draftNext(view);
  const errors = view.issues.filter((i) => i.level === "error").length;
  const kept = Object.values(view.claims).filter((c) => c.kept).map((c) => c.id);
  const added = view.draft.added ?? [];
  return {
    json: { ...view, next },
    text: [
      ...(done ? [done] : []),
      `${view.draft.id}  ${view.title}  revision ${view.draft.revision}${view.draft.edited ? `, edited ${view.draft.edited}` : ""}`,
      ...(view.fitChecked && view.fitChecked > view.draft.fit ? [`The fit was checked again on ${view.fitChecked}, after this draft (${view.draft.fit}).`] : []),
      `${view.issues.length} issues (${errors} errors), ${view.unused.length} allowed Claims unused.`,
      ...(added.length ? [`Added to this CV on purpose: ${added.join(", ")}.`] : []),
      ...(kept.length ? [`Kept, but the latest fit no longer picks them: ${kept.join(", ")}. Add each on the user's say-so (claim add) or delete its lines.`] : []),
      `Next: ${next.step}. ${next.reason}`,
    ],
  };
}

function mustDraft(target: string, deps: CvDeps): DraftView {
  const view = loadDraft(target, deps);
  if (!view) throw new GapError(`${target} has no draft yet.`, 404);
  return view;
}

function letterResult(view: LetterView, done?: string) {
  const next = letterNext(view);
  return {
    json: { ...view, next },
    text: [
      ...(done ? [done] : []),
      `${view.job.id}  ${view.title}${view.letter ? `  letter revision ${view.letter.revision}` : "  no letter yet"}${view.motivation ? "" : ", no motivation yet"}`,
      ...(view.letter ? [`${view.issues.length} code-check findings.`] : []),
      `Next: ${next.step}. ${next.reason}`,
    ],
  };
}

function learnResult(r: LearnResponse) {
  return {
    json: r,
    text: [
      ...(r.done ? [r.done] : []),
      r.proposals.length ? `${r.proposals.length} open proposals:` : "No open proposals.",
      ...r.proposals.map((p) => `  ${p.id}  ${p.claim}  "${p.current}" → "${p.value}"`),
    ],
  };
}

const fileResult = (f: { path: string; name: string }) => ({ json: f, text: [f.path] });

export const COMMANDS: Command[] = [
  {
    name: "jobs",
    args: "",
    about: "saved jobs with their latest fit counts",
    routes: ["GET /api/cv/jobs"],
    run: ({ deps }) => {
      const r = listJobs(deps);
      return { json: r, text: r.jobs.map((j) => `${j.id}  ${j.saved}  ${j.title}${j.company ? ` (${j.company})` : ""}`) };
    },
  },
  {
    name: "job",
    args: "<JOB-id>",
    about: "a job, its fit view, and whether it has a draft and a letter",
    routes: ["GET /api/cv/jobs/:job"],
    run: async ({ args, deps }) => {
      const view = await loadJobView(args[0]!, deps);
      if (!view) throw new GapError(`No saved job ${args[0]}.`, 404);
      return {
        json: view,
        text: [
          `${view.job.id}  ${view.job.title}${view.job.company ? ` (${view.job.company})` : ""}`,
          view.draft ? `CV draft: revision ${view.draft.revision}` : "No CV draft yet.",
          view.letter ? `Letter: revision ${view.letter.revision}` : "No letter yet.",
        ],
      };
    },
  },
  {
    name: "setups",
    args: "",
    about: "generic CV setups and their drafts",
    routes: ["GET /api/cv/setups"],
    run: ({ deps }) => {
      const r = listSetups(deps);
      return { json: r, text: r.setups.map((s) => `${s.id}  ${s.title}${s.default ? " (default)" : ""}${s.draft ? `  draft revision ${s.draft.revision}` : ""}`) };
    },
  },
  {
    name: "draft show",
    args: "<JOB-id | SETUP-id> [--edit]",
    about: "the CV draft, its checks, review, export, versions and next step; --edit prints it as the edit file draft save takes",
    routes: both("GET", "draft"),
    run: ({ args, values, deps }) => {
      const view = mustDraft(args[0]!, deps);
      if (values.edit) {
        const edit = draftEdit(view);
        return { json: edit, text: [JSON.stringify(edit, null, 2)] };
      }
      return draftResult(view);
    },
  },
  {
    name: "draft new",
    args: "<JOB-id | SETUP-id> [--relocation] [--replace] [--skeleton] [--model M]",
    about:
      "a new draft from the job's fit or the setup; for a job the summary writer writes the headline and Summary (model call; --replace drops the old draft and its edits). --skeleton: a job CV with the fixed parts only, for the agent to fill (cv-draft skill); it may cite any CV-eligible Claim",
    routes: both("POST", "draft"),
    writes: true,
    run: async ({ args, values, deps }) =>
      draftResult(
        await createDraft(args[0]!, { relocation: values.relocation, replace: values.replace, model: values.model, skeleton: values.skeleton }, deps),
        values.skeleton ? "Skeleton drafted: pick the lines, then draft summary." : "Drafted.",
      ),
  },
  {
    name: "draft summary",
    args: "<JOB-id> [--revision N] [--model M]",
    about: "write the job CV's headline, descriptor and Summary again from the posting, fit and bank (model call); a new revision",
    routes: ["POST /api/cv/jobs/:job/draft/summary"],
    writes: true,
    run: async ({ args, values, deps }) =>
      draftResult(await rewriteSummary(args[0]!, { revision: revision(values), model: values.model }, deps), "Summary written."),
  },
  {
    name: "draft save",
    args: "<JOB-id | SETUP-id> --file edit.json [--revision N]",
    about: "save edits: the file is draft show --edit's output, changed",
    routes: both("PUT", "draft"),
    writes: true,
    run: ({ args, values, deps }) => draftResult(saveDraft(args[0]!, readEdit(values), deps), "Saved."),
  },
  {
    name: "claim add",
    args: "<JOB-id | SETUP-id> <CLM-id> [--revision N] --confirmed-by-user",
    about: "let this draft cite an approved, CV-eligible bank Claim its fit left out (the user's decision)",
    routes: both("POST", "claims/:claim"),
    writes: true,
    user: true,
    run: ({ args, values, deps }) => draftResult(addDraftClaim(args[0]!, args[1], { revision: revision(values) }, deps), `Added ${args[1]} to this CV.`),
  },
  {
    name: "claim remove",
    args: "<JOB-id | SETUP-id> <CLM-id> [--revision N]",
    about: "take back a Claim added with claim add (lines citing it stay, with a warning)",
    routes: both("DELETE", "claims/:claim"),
    writes: true,
    run: ({ args, values, deps }) => draftResult(removeDraftClaim(args[0]!, args[1], { revision: revision(values) }, deps), `Took ${args[1]} back.`),
  },
  {
    name: "review",
    args: "<JOB-id | SETUP-id> [--model M]",
    about: "code check and faithfulness judge on the saved draft (model call)",
    routes: both("POST", "review"),
    writes: true,
    run: async ({ args, values, deps }) => {
      const review = await reviewSavedDraft(args[0]!, { model: values.model }, deps);
      return draftResult(mustDraft(args[0]!, deps), `Reviewed revision ${review.revision}: ${review.result} (${review.code.length} code, ${review.judge.length} judge).`);
    },
  },
  {
    name: "templates",
    args: "",
    about: "the renderer's CV templates",
    routes: ["GET /api/cv/templates"],
    run: async ({ deps }) => {
      const r = await deps.renderer.templates().catch((e: Error) => Promise.reject(new GapError(e.message, 500)));
      return { json: r, text: r.templates.map((t) => `${t.id}${t.id === r.default ? " (default)" : ""}  ${t.name}: ${t.description}`) };
    },
  },
  {
    name: "export",
    args: "<JOB-id | SETUP-id> [--template T] [--revision N]",
    about: "render the approved revision as DOCX and PDF",
    routes: both("POST", "export"),
    writes: true,
    run: async ({ args, values, deps }) => {
      const r = await exportSavedDraft(args[0]!, { template: values.template, revision: revision(values) }, deps);
      return draftResult(mustDraft(args[0]!, deps), `Exported revision ${r.revision} with ${r.template}.${copiedNote(r)}`);
    },
  },
  {
    name: "file",
    args: "<JOB-id | SETUP-id> docx|pdf",
    about: "path of the exported file",
    routes: [...both("GET", "export/docx"), ...both("GET", "export/pdf")],
    run: ({ args, deps }) => fileResult(exportedFile(args[0]!, format(args[1]), deps)),
  },
  {
    name: "approve",
    args: "<JOB-id | SETUP-id> --revision N [--accept AT,…] --confirmed-by-user",
    about: "approve a reviewed revision (the user's decision)",
    routes: both("POST", "approve"),
    writes: true,
    user: true,
    run: ({ args, values, deps }) => {
      const v = approveDraft(args[0]!, { revision: revision(values), accept: accepted(values) }, deps);
      return draftResult(mustDraft(args[0]!, deps), `Approved revision ${v.revision} on ${v.approved}.`);
    },
  },
  {
    name: "sent",
    args: "<JOB-id | SETUP-id> --revision N [--application FOLDER] --confirmed-by-user",
    about: "mark the exported revision sent; keeps its files (the user's decision)",
    routes: both("POST", "sent"),
    writes: true,
    user: true,
    run: ({ args, values, deps }) => {
      const v = markSent(args[0]!, { revision: revision(values), application: values.application }, deps);
      return draftResult(mustDraft(args[0]!, deps), `Marked revision ${v.revision} sent on ${v.sent}${v.application ? `; PDF copied to applications/${v.application}` : ""}.`);
    },
  },
  {
    name: "version-file",
    args: "<JOB-id | SETUP-id> <N> docx|pdf",
    about: "path of a sent revision's file",
    routes: [...both("GET", "versions/:n/docx"), ...both("GET", "versions/:n/pdf")],
    run: ({ args, deps }) => fileResult(versionDownload(args[0]!, Number(args[1]), format(args[2]), deps)),
  },
  {
    name: "applications",
    args: "",
    about: "applications/ folders a sent PDF can be copied to",
    routes: ["GET /api/cv/applications"],
    run: ({ deps }) => {
      const applications = listApplications(deps);
      return { json: { applications }, text: applications };
    },
  },
  {
    name: "motivations",
    args: "",
    about: "every saved motivation, to reuse from",
    routes: ["GET /api/cv/motivations"],
    run: ({ deps }) => {
      const r = listMotivations(deps);
      return { json: r, text: r.motivations.map((m) => `${m.job}  ${m.title}  edited ${m.edited}`) };
    },
  },
  {
    name: "motivation save",
    args: "<JOB-id> --file text.md | --text TEXT",
    about: "save why the user wants this job, in the user's words",
    routes: ["PUT /api/cv/jobs/:job/motivation"],
    writes: true,
    run: ({ args, values, deps }) => {
      const text = values.file ? readFileSync(values.file, "utf8") : values.text;
      saveMotivation(args[0]!, { text }, deps);
      return letterResult(letterView(args[0]!, deps), "Motivation saved.");
    },
  },
  {
    name: "letter show",
    args: "<JOB-id> [--edit]",
    about: "the motivation, the letter, its checks and next step; --edit prints it as the edit file letter save takes",
    routes: ["GET /api/cv/jobs/:job/letter"],
    run: ({ args, values, deps }) => {
      const view = letterView(args[0]!, deps);
      if (values.edit) {
        const edit = letterEdit(view);
        return { json: edit, text: [JSON.stringify(edit, null, 2)] };
      }
      return letterResult(view);
    },
  },
  {
    name: "letter new",
    args: "<JOB-id> [--replace] [--relocation] [--model M]",
    about: "the agent drafts the letter from the motivation and the fit (model call)",
    routes: ["POST /api/cv/jobs/:job/letter"],
    writes: true,
    run: async ({ args, values, deps }) => letterResult(await draftLetter(args[0]!, { replace: values.replace, relocation: values.relocation, model: values.model }, deps), "Drafted."),
  },
  {
    name: "letter save",
    args: "<JOB-id> --file edit.json [--revision N]",
    about: "save edits: the file is letter show --edit's output, changed",
    routes: ["PUT /api/cv/jobs/:job/letter"],
    writes: true,
    run: ({ args, values, deps }) => letterResult(saveLetter(args[0]!, readEdit(values), deps), "Saved."),
  },
  {
    name: "letter review",
    args: "<JOB-id> [--model M]",
    about: "code check and judge on the saved letter (model call)",
    routes: ["POST /api/cv/jobs/:job/letter/review"],
    writes: true,
    run: async ({ args, values, deps }) => {
      const r = await reviewLetter(args[0]!, { model: values.model }, deps);
      return letterResult(letterView(args[0]!, deps), `Reviewed revision ${r.revision}: ${r.result} (${r.code.length} code, ${r.judge.length} judge).`);
    },
  },
  {
    name: "letter approve",
    args: "<JOB-id> --revision N [--accept AT,…] --confirmed-by-user",
    about: "approve a reviewed letter revision (the user's decision)",
    routes: ["POST /api/cv/jobs/:job/letter/approve"],
    writes: true,
    user: true,
    run: ({ args, values, deps }) => {
      const v = approveLetter(args[0]!, { revision: revision(values), accept: accepted(values) }, deps);
      return letterResult(letterView(args[0]!, deps), `Approved revision ${v.revision} on ${v.approved}.`);
    },
  },
  {
    name: "letter export",
    args: "<JOB-id> [--revision N]",
    about: "render the approved letter as DOCX and PDF",
    routes: ["POST /api/cv/jobs/:job/letter/export"],
    writes: true,
    run: async ({ args, values, deps }) => {
      const r = await exportLetter(args[0]!, { revision: revision(values) }, deps);
      return letterResult(letterView(args[0]!, deps), `Exported revision ${r.revision}.${copiedNote(r)}`);
    },
  },
  {
    name: "letter sent",
    args: "<JOB-id> --revision N [--application FOLDER] --confirmed-by-user",
    about: "mark the exported letter sent; keeps its files (the user's decision)",
    routes: ["POST /api/cv/jobs/:job/letter/sent"],
    writes: true,
    user: true,
    run: ({ args, values, deps }) => {
      const v = markLetterSent(args[0]!, { revision: revision(values), application: values.application }, deps);
      return letterResult(letterView(args[0]!, deps), `Marked revision ${v.revision} sent on ${v.sent}${v.application ? `; PDF copied to applications/${v.application}` : ""}.`);
    },
  },
  {
    name: "letter file",
    args: "<JOB-id> docx|pdf",
    about: "path of the exported letter",
    routes: ["GET /api/cv/jobs/:job/letter/export/docx", "GET /api/cv/jobs/:job/letter/export/pdf"],
    run: ({ args, deps }) => fileResult(letterFile(args[0]!, format(args[1]), deps)),
  },
  {
    name: "letter version-file",
    args: "<JOB-id> <N> docx|pdf",
    about: "path of a sent letter revision's file",
    routes: ["GET /api/cv/jobs/:job/letter/versions/:n/docx", "GET /api/cv/jobs/:job/letter/versions/:n/pdf"],
    run: ({ args, deps }) => fileResult(letterVersionDownload(args[0]!, Number(args[1]), format(args[2]), deps)),
  },
  {
    name: "learn",
    args: "",
    about: "open wording proposals from sent CVs",
    routes: ["GET /api/cv/learn"],
    run: ({ deps }) => learnResult(listLearn(deps)),
  },
  {
    name: "learn accept",
    args: "<L-id> --confirmed-by-user",
    about: "make the proposed wording the Claim's first one; writes the bank (the user's decision)",
    routes: ["POST /api/cv/learn/:learn/accept"],
    writes: true,
    user: true,
    run: ({ args, deps }) => learnResult(decideLearn(args[0]!, "accept", deps)),
  },
  {
    name: "learn decline",
    args: "<L-id> --confirmed-by-user",
    about: "never propose this wording again (the user's decision)",
    routes: ["POST /api/cv/learn/:learn/decline"],
    writes: true,
    user: true,
    run: ({ args, deps }) => learnResult(decideLearn(args[0]!, "decline", deps)),
  },
  {
    name: "critique",
    args: "<JOB-id | SETUP-id | cv.md> [--revision N] [--posting FILE] [--title T] [--model M] [--out FILE] [--no-feedback]",
    about: "on-demand recruiter critique, then the employer feedback check (model calls); only when the user asks, never part of review or approve",
    routes: [],
    writes: true,
    run: async ({ args, values, deps, io }) => {
      const { critique, feedback, report, out } = await runCritique({
        target: args[0]!,
        revision: revision(values),
        posting: values.posting,
        title: values.title,
        model: values.model,
        out: values.out,
        cvsDir: deps.cvsDir(),
        jobsDir: deps.jobsDir(),
        today: deps.today(),
        noFeedback: values["no-feedback"],
        critique: deps.critique,
        feedback: deps.feedback,
        onStart: (cv, model) => io.err(`Critiquing ${cv} with ${model} …`),
      });
      if (!out) return { json: { critique, feedback, report }, text: [report] };
      return {
        json: { critique, feedback, out },
        text: [
          `Score ${critique.score}/10${critique.capped ? " (capped: spelling or grammar)" : ""}`,
          ...PARTS.map((part) => `- ${PART_NAMES[part]}: ${critique.scores[part]} (judge ${critique.ratings[part]})`),
          "Fix first:",
          ...critique.fixes.map((f, i) => `${i + 1}. ${f}`),
          ...feedbackLines(feedback),
          `Report: ${out}`,
        ],
      };
    },
  },
];

/** The employer feedback items that apply and fall short, one line each. */
export function feedbackLines(f: Feedback | { skipped: string }): string[] {
  if ("skipped" in f) return [`Employer feedback: not checked (${f.skipped})`];
  const open = f.findings.filter((x) => x.verdict === "weak" || x.verdict === "missing");
  const applies = f.findings.filter((x) => x.verdict !== "n/a").length;
  return [
    `Employer feedback: ${open.length} of ${applies} applying item${applies === 1 ? "" : "s"} to fix`,
    ...open.map((x) => `- ${x.item.id} ${x.item.name} (${x.verdict}, ${x.item.kind === "cv" ? "fix in CV" : "career fact"}): ${x.fix || x.why}`),
  ];
}

/** How many positional arguments each command takes after its name. */
function arity(c: Command): number {
  return c.args.replace(/\[[^\]]*\]/g, "").match(/<[^>]+>|docx\|pdf/g)?.length ?? 0;
}

export function usage(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return [
    "Usage: npm run cv -- <command> [--json]",
    ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.args}${c.args ? "  " : ""}${c.about}`),
    "Every command takes --json. A job and its fit come from npm run jobs -- save / check.",
    "approve, sent, claim add and learn accept/decline are the user's decisions: run them only after the user says so in chat, with --confirmed-by-user.",
  ].join("\n");
}

const USER_ONLY = "Ask the user first: this is the user's own decision. Run it only after the user says so in chat, with --confirmed-by-user.";

/** Runs one command; returns the exit code. */
export async function runCv(argv: string[], deps: CvCliDeps = defaultCvDeps, io: Io = { out: (s) => console.log(s), err: (s) => console.error(s) }): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean", default: false },
        edit: { type: "boolean", default: false },
        relocation: { type: "boolean", default: false },
        replace: { type: "boolean", default: false },
        skeleton: { type: "boolean", default: false },
        "confirmed-by-user": { type: "boolean", default: false },
        "no-feedback": { type: "boolean", default: false },
        revision: { type: "string" },
        file: { type: "string" },
        text: { type: "string" },
        model: { type: "string" },
        template: { type: "string" },
        accept: { type: "string", multiple: true },
        application: { type: "string" },
        posting: { type: "string" },
        title: { type: "string" },
        out: { type: "string" },
      },
    });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${usage()}`);
    return 2;
  }
  const values = parsed.values as Values;
  const words = parsed.positionals;
  // The longest command name that starts the words: "letter show" before "letter".
  const command = [...COMMANDS]
    .sort((a, b) => b.name.length - a.name.length)
    .find((c) => c.name.split(" ").every((w, i) => words[i] === w));
  const args = command ? words.slice(command.name.split(" ").length) : [];
  if (!command || args.length !== arity(command)) {
    io.err(usage());
    return 2;
  }
  const fail = (message: string, status: number) => {
    io.err(message);
    if (values.json) io.out(JSON.stringify({ error: message, status }, null, 2));
    return 1;
  };
  if (command.user && !values["confirmed-by-user"]) return fail(USER_ONLY, 403);
  try {
    const result = await command.run({ args, values, deps, io });
    if (values.json) io.out(JSON.stringify(result.json, null, 2));
    else for (const line of result.text) io.out(line);
    return 0;
  } catch (e) {
    if (e instanceof GapError) return fail(e.message, e.status);
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

// Run as a script, not when a test imports it.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCv(process.argv.slice(2));
}

/** Where an export put its copies, for the command's message. */
function copiedNote(r: { application?: string; copied?: string[] }): string {
  return r.application ? ` Copied to applications/${r.application}/: ${(r.copied ?? []).join(", ")}.` : " Not copied to an application folder (none found).";
}
