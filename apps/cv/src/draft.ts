import type { v3 } from "@career/core";
import type { evaluationBank, generateStructured, JobDeps } from "@career/gap-checker";
import type { DraftView } from "./view.ts";
import { assertRevision, build, changeCitation, ensureSameDraft, loadSaved, requireDraft, save } from "./v3/draft.ts";
import { draftView } from "./v3/history.ts";
import { writtenSummary, type CallBody } from "./v3/models.ts";
import { locations, write } from "./v3/store.ts";

/**
 * A CV draft: built from the approved Wordings its job's fit or its generic
 * Setup selects, then edited on the page or by an agent. Saving checks every
 * line's citations against that selection, plus the evidence the user added to
 * this draft on purpose (`added`).
 *
 * A job CV whose lines the agent picks (`draft new --skeleton`, the cv-draft
 * skill) is marked `selection: "agent"` and may cite any fact in the bank.
 */

export type DraftDeps = {
  jobsDir: () => string;
  fitsDir: () => string;
  cvsDir: () => string;
  readBank: () => v3.Snapshot;
  currentBank?: JobDeps["currentBank"];
  gapBank?: (bank: v3.Snapshot) => ReturnType<typeof evaluationBank>;
  /** Tests replace every model call with a fake. */
  callModel?: typeof generateStructured;
  today: () => string;
};

export function loadDraft(target: string, deps: DraftDeps): DraftView | undefined {
  const bank = deps.readBank();
  const saved = loadSaved(target, deps);
  return saved && draftView(target, saved, bank, deps);
}

/**
 * A new draft from the job's fit or the Setup. For a job CV the summary writer
 * then writes the headline, descriptor and Summary; a generic CV keeps its
 * Setup's. `skeleton`: a job CV with the fixed parts only, for the agent to
 * fill; no model call, the Summary comes after the lines.
 */
export async function createDraft(
  target: string,
  body: CallBody & { relocation?: unknown; replace?: unknown; skeleton?: unknown },
  deps: DraftDeps,
): Promise<DraftView> {
  const bank = deps.readBank();
  const before = loadSaved(target, deps);
  let draft = build(target, body, bank, deps);
  if (draft.job && !draft.selection && draft.roles.some(r => r.bullets.length))
    draft = await writtenSummary(target, draft, body, bank, deps);
  ensureSameDraft(target, before, deps);
  write(locations(deps).draft(target), draft, { previous: before });
  return draftView(target, draft, bank, deps);
}

/**
 * Writes a job CV's headline, descriptor and Summary again and saves them as a
 * new revision; the rest of the draft stays as it is.
 */
export async function rewriteSummary(target: string, body: CallBody, deps: DraftDeps): Promise<DraftView> {
  const bank = deps.readBank();
  const before = requireDraft(target, deps);
  assertRevision(target, before, body, deps);
  const written = await writtenSummary(target, before, body, bank, deps);
  ensureSameDraft(target, before, deps);
  const draft = { ...written, revision: before.revision + 1, edited: deps.today() };
  write(locations(deps).draft(target), draft, { previous: before });
  return draftView(target, draft, bank, deps);
}

/** Saves the page's edits as a new revision. Refused when the draft changed since the page loaded it. */
export function saveDraft(target: string, body: { revision?: unknown; revisionToken?: unknown; draft?: unknown }, deps: DraftDeps): DraftView {
  const bank = deps.readBank();
  return draftView(target, save(target, body, bank, deps), bank, deps);
}

type CitationBody = { revision?: unknown; revisionToken?: unknown };

/**
 * Lets one draft cite evidence its fit or Setup left out, on the user's
 * say-so. Stored in the draft (`added`), never in the fit. A new revision, so
 * the review must run again; it adds no line yet.
 */
export function addCitation(target: string, citation: unknown, body: CitationBody, deps: DraftDeps): DraftView {
  const bank = deps.readBank();
  return draftView(target, changeCitation(target, citation, body, true, bank, deps), bank, deps);
}

/** Takes back evidence the user added. Lines that cite it stay, with a warning, until they are deleted. */
export function removeCitation(target: string, citation: unknown, body: CitationBody, deps: DraftDeps): DraftView {
  const bank = deps.readBank();
  return draftView(target, changeCitation(target, citation, body, false, bank, deps), bank, deps);
}
