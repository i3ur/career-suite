import {
  allowedClaims,
  buildDraft,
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
 * A job's CV draft (roadmap 1.4): built from the Claims its fit allows, then
 * edited on the page. Saving checks every line's Claims against the fit;
 * a Claim the fit doesn't allow is refused, the rest is shown as advice.
 */

export type DraftDeps = {
  jobsDir: () => string;
  fitsDir: () => string;
  cvsDir: () => string;
  readBank: () => v2.BankV2;
  today: () => string;
};

function inputs(jobId: string, deps: DraftDeps) {
  const job = readJob(jobId, deps.jobsDir());
  if (!job) throw new GapError(`No saved job ${jobId}.`, 404);
  const fit = readFit(jobId, deps.fitsDir());
  if (!fit) throw new GapError("Check the fit first: a draft uses only the Claims the check matched.", 409);
  return { job, fit, bank: deps.readBank() };
}

export function draftView(draft: CvDraft, fit: Fit, bank: v2.BankV2, review?: CvReview, exported?: CvExport): DraftView {
  const allowed = allowedClaims(bank, fit, draft.relocation);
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
    fitChecked: fit.checked,
    ...(review ? { review } : {}),
    ...(exported ? { export: exported } : {}),
  };
}

export function loadDraft(jobId: string, deps: DraftDeps): DraftView | undefined {
  const draft = readDraft(jobId, deps.cvsDir());
  if (!draft) return undefined;
  const { fit, bank } = inputs(jobId, deps);
  return draftView(draft, fit, bank, readReview(jobId, deps.cvsDir()), readExport(jobId, deps.cvsDir()));
}

export function createDraft(jobId: string, body: { relocation?: unknown; replace?: unknown }, deps: DraftDeps): DraftView {
  const { job, fit, bank } = inputs(jobId, deps);
  const old = readDraft(jobId, deps.cvsDir());
  if (old && body.replace !== true) throw new GapError("This job already has a draft. Draft again only to replace it and lose your edits.", 409);
  const draft = buildDraft({ bank, fit, requirements: job.requirements, relocation: body.relocation === true, today: deps.today() });
  if (old) {
    draft.revision = old.revision + 1;
    draft.created = old.created;
  }
  writeDraft(draft, deps.cvsDir());
  return draftView(draft, fit, bank, readReview(jobId, deps.cvsDir()), readExport(jobId, deps.cvsDir()));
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
export function saveDraft(jobId: string, body: { revision?: unknown; draft?: unknown }, deps: DraftDeps): DraftView {
  const { fit, bank } = inputs(jobId, deps);
  const old = readDraft(jobId, deps.cvsDir());
  if (!old) throw new GapError("This job has no draft yet.", 404);
  if (body.revision !== old.revision) throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  const edit = (body.draft && typeof body.draft === "object" ? body.draft : {}) as DraftEdit;

  const next: CvDraft = { ...old, revision: old.revision + 1, edited: deps.today() };
  for (const s of LINE_SECTIONS) next[s] = cleanLines(edit[s], s);
  const bullets = edit.roles && typeof edit.roles === "object" ? edit.roles : {};
  next.roles = old.roles.map((r) => ({ ...r, bullets: cleanLines(bullets[r.role] ?? [], r.heading) }));
  if (!next.header.length) throw new GapError("The header needs at least your name.", 400);

  const errors = checkDraft(next, bank, allowedClaims(bank, fit, next.relocation)).filter((i) => i.level === "error");
  if (errors.length) throw new GapError(errors.map((e) => e.message).join(" "), 400);
  writeDraft(next, deps.cvsDir());
  return draftView(next, fit, bank, readReview(jobId, deps.cvsDir()), readExport(jobId, deps.cvsDir()));
}
