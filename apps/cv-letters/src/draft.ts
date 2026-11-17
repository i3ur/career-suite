import {
  allowedClaims,
  allowedFrom,
  buildDraft,
  defaultSetup,
  isSetupId,
  readSetup,
  readVersions,
  type CvSetup,
  type CvVersion,
  checkDraft,
  claimText,
  cvEligible,
  draftClaims,
  LINE_SECTIONS,
  readDraft,
  readExport,
  readFit,
  readReview,
  readJob,
  type Job,
  wordingApproved,
  writeDraft,
  type CvDraft,
  type CvExport,
  type CvReview,
  type DraftLine,
  type Fit,
  type v2,
} from "@career/core";
import { GapError } from "@career/gap-checker";
import type { DraftClaim, DraftEdit, DraftView } from "./view.ts";

/**
 * A CV draft (roadmap 1.4): built from the Claims its job's fit allows, or for
 * a generic CV (roadmap 1.7) from its setup's Claims, then edited on the page.
 * Saving checks every line's Claims against that list; a Claim outside it is
 * refused, the rest is shown as advice.
 */

export type DraftDeps = {
  jobsDir: () => string;
  fitsDir: () => string;
  cvsDir: () => string;
  readBank: () => v2.BankV2;
  today: () => string;
};

/** What a draft is checked against: its job's fit, or its generic setup. */
export type DraftSource = { job: Job; fit: Fit; setup?: undefined } | { setup: CvSetup; job?: undefined; fit?: undefined };

export function sourceClaims(source: DraftSource, bank: v2.BankV2, relocation: boolean): Set<string> {
  return source.setup ? allowedFrom(bank, source.setup.claims, relocation) : allowedClaims(bank, source.fit, relocation);
}

/** The job's fit or the setup a draft for `target` (JOB-… or SETUP-…) is checked against. */
export function draftSource(target: string, deps: DraftDeps): DraftSource {
  if (isSetupId(target)) {
    const setup = readSetup(target, deps.cvsDir());
    if (!setup) throw new GapError(`No saved setup ${target}.`, 404);
    return { setup };
  }
  const job = readJob(target, deps.jobsDir());
  if (!job) throw new GapError(`No saved job ${target}.`, 404);
  const fit = readFit(target, deps.fitsDir());
  if (!fit) throw new GapError("Check the fit first: a draft uses only the Claims the check matched.", 409);
  return { job, fit };
}

function inputs(target: string, deps: DraftDeps) {
  return { source: draftSource(target, deps), bank: deps.readBank() };
}

/** What the page shows beside the draft: its review, export and versions. */
function extras(target: string, draft: CvDraft, deps: DraftDeps) {
  const dir = deps.cvsDir();
  return { review: readReview(target, dir), exported: readExport(target, dir), versions: readVersions(draft.id, dir) };
}

export function draftView(
  draft: CvDraft,
  source: DraftSource,
  bank: v2.BankV2,
  review?: CvReview,
  exported?: CvExport,
  versions: CvVersion[] = [],
): DraftView {
  const allowed = sourceClaims(source, bank, draft.relocation);
  const eligible = cvEligible(bank);
  const cited = draftClaims(draft);
  const claims: Record<string, DraftClaim> = {};
  for (const id of new Set([...allowed, ...cited])) {
    const c = eligible.get(id);
    claims[id] = c
      ? { id, text: claimText(c), wordings: c.wording ?? [], approved: wordingApproved(c), allowed: allowed.has(id) }
      : { id, text: "", wordings: [], approved: false, allowed: false, missing: true };
  }
  const citedSet = new Set(cited);
  return {
    draft,
    issues: checkDraft(draft, bank, allowed),
    claims,
    unused: [...allowed].filter((id) => !citedSet.has(id)),
    fitChecked: source.fit?.checked ?? "",
    title: source.setup ? source.setup.title : `${source.job.title}${source.job.company ? ` · ${source.job.company}` : ""}`,
    ...(review ? { review } : {}),
    ...(exported ? { export: exported } : {}),
    versions: versions.map(({ draft: _draft, ...v }) => v),
  };
}

export function loadDraft(target: string, deps: DraftDeps): DraftView | undefined {
  const draft = readDraft(target, deps.cvsDir());
  if (!draft) return undefined;
  const { source, bank } = inputs(target, deps);
  const x = extras(target, draft, deps);
  return draftView(draft, source, bank, x.review, x.exported, x.versions);
}

export function createDraft(target: string, body: { relocation?: unknown; replace?: unknown }, deps: DraftDeps): DraftView {
  const { source, bank } = inputs(target, deps);
  const old = readDraft(target, deps.cvsDir());
  if (old && body.replace !== true) throw new GapError("This CV already has a draft. Draft again only to replace it and lose your edits.", 409);
  const relocation = body.relocation === true;
  const today = deps.today();
  // A generic CV takes its setup's headline; a job CV starts from the default setup's (or keeps the one you typed).
  const lead = source.setup ?? defaultSetup(deps.cvsDir());
  const headline = old?.headline || lead?.headline || "";
  const descriptor = old?.descriptor || lead?.descriptor || "";
  const draft = source.setup
    ? buildDraft({ bank, setup: source.setup, relocation, today, headline, descriptor })
    : buildDraft({ bank, fit: source.fit, requirements: source.job.requirements, relocation, today, headline, descriptor });
  if (old) {
    draft.revision = old.revision + 1;
    draft.created = old.created;
  }
  writeDraft(draft, deps.cvsDir());
  const x = extras(target, draft, deps);
  return draftView(draft, source, bank, x.review, x.exported, x.versions);
}

const MAX_LINE = 600;

function cleanLine(value: unknown, where: string): DraftLine {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const text = typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new GapError(`${where}: a line can't be empty; delete it instead.`, 400);
  if (text.length > MAX_LINE) throw new GapError(`${where}: the line is longer than ${MAX_LINE} characters.`, 400);
  if (text.includes("<!--") || text.includes("-->")) throw new GapError(`${where}: a line can't hold an HTML comment.`, 400);
  if (text.startsWith("#") || text.startsWith("- ")) throw new GapError(`${where}: start the line with a word, not "#" or "- ".`, 400);
  const claims = Array.isArray(raw.claims) ? raw.claims : [];
  if (!claims.every((id): id is string => typeof id === "string" && /^CLM-[A-Z0-9-]+$/.test(id)))
    throw new GapError(`${where}: Claim ids look like CLM-….`, 400);
  return { text, claims: [...new Set(claims)] };
}

function cleanLines(value: unknown, where: string): DraftLine[] {
  if (!Array.isArray(value)) throw new GapError(`${where} must be a list of lines.`, 400);
  return value.map((l, i) => cleanLine(l, `${where} line ${i + 1}`));
}

/**
 * Saves the page's edits. Lines may change, move, go or come from an unused
 * Claim; the Roles, their headings and dates stay as drafted. Refused when the
 * draft changed since the page loaded it or a line cites a Claim the fit
 * doesn't allow.
 */
const MAX_HEADLINE = 160;

function cleanHeadline(value: unknown, where: string): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length > MAX_HEADLINE) throw new GapError(`${where} is longer than ${MAX_HEADLINE} characters.`, 400);
  if (/<!--|-->|\*\*/.test(text) || text.startsWith("#") || text.startsWith("- ")) throw new GapError(`${where}: plain words only, no Markdown.`, 400);
  return text;
}

export function saveDraft(target: string, body: { revision?: unknown; draft?: unknown }, deps: DraftDeps): DraftView {
  const { source, bank } = inputs(target, deps);
  const old = readDraft(target, deps.cvsDir());
  if (!old) throw new GapError("This job has no draft yet.", 404);
  if (body.revision !== old.revision) throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  const edit = (body.draft && typeof body.draft === "object" ? body.draft : {}) as DraftEdit;

  const next: CvDraft = { ...old, revision: old.revision + 1, edited: deps.today() };
  if (edit.headline !== undefined) next.headline = cleanHeadline(edit.headline, "The headline");
  if (edit.descriptor !== undefined) next.descriptor = cleanHeadline(edit.descriptor, "The descriptor");
  for (const s of LINE_SECTIONS) next[s] = cleanLines(edit[s], s);
  const bullets = edit.roles && typeof edit.roles === "object" ? edit.roles : {};
  next.roles = old.roles.map((r) => ({ ...r, bullets: cleanLines(bullets[r.role] ?? [], r.heading) }));
  if (!next.header.length) throw new GapError("The header needs at least your name.", 400);

  const errors = checkDraft(next, bank, sourceClaims(source, bank, next.relocation)).filter((i) => i.level === "error");
  if (errors.length) throw new GapError(errors.map((e) => e.message.replace("this job's fit", source.setup ? "this setup" : "this job's fit")).join(" "), 400);
  writeDraft(next, deps.cvsDir());
  const x = extras(target, next, deps);
  return draftView(next, source, bank, x.review, x.exported, x.versions);
}
