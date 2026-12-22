import {
  defaultSetup,
  agentAllowed,
  allowedClaims,
  allowedFrom,
  buildDraft,
  isSetupId,
  readSetup,
  readVersions,
  type CvSetup,
  type CvVersion,
  checkDraft,
  claimText,
  condensedProblem,
  earlierRolesText,
  cvEligible,
  draftClaims,
  keptClaims,
  LINE_SECTIONS,
  summaryCitable,
  readDraft,
  readExport,
  readFit,
  readReview,
  readJob,
  skeletonDraft,
  type Job,
  wordingApproved,
  writeDraft,
  dataRootOf,
  type CvDraft,
  type CvExport,
  type CvReview,
  type DraftLine,
  type DraftProject,
  type Fit,
  type v2,
  type v3,
  type readVersionedBank,
} from "@career/core";
import { GapError, type evaluationBank, type generateStructured, type JobDeps } from "@career/gap-checker";
import { loadCvModelSettings, summarySettings, type ModelOverride } from "./model-settings.ts";
import { withSummary, writeSummaryText } from "./summary.ts";
import type { DraftClaim, DraftEdit, DraftView } from "./view.ts";
import { build, changeCitation, ensureSameDraft, loadSaved, requireDraft, assertRevision, save } from "./v3/draft.ts";
import { viewV3 } from "./v3/history.ts";
import { writtenSummary, type CallBody } from "./v3/models.ts";
import { bankV3, locations, write } from "./v3/store.ts";

/**
 * A CV draft (roadmap 1.4): built from the Claims its job's fit allows, or for
 * a generic CV (roadmap 1.7) from its setup's Claims, then edited on the page.
 * Saving checks every line's Claims against that list, plus the Claims the
 * user added to this draft on purpose (`added`). A Claim outside both is
 * refused, unless the saved draft already cites it (a new fit left it out):
 * then it is kept with a warning. The rest is shown as advice.
 *
 * A job CV whose lines the agent picks (`draft new --skeleton`, the cv-draft
 * skill) is marked `selection: "agent"` and may cite any CV-eligible Claim:
 * no `claim add`, no `not-in-fit`, no unused or addable lists.
 */

export type DraftDeps = {
  jobsDir: () => string;
  fitsDir: () => string;
  cvsDir: () => string;
  readBank: () => v2.BankV2;
  readSelectedBank?: typeof readVersionedBank;
  currentBank?: JobDeps["currentBank"];
  gapBank?: (bank: v3.Snapshot) => ReturnType<typeof evaluationBank>;
  v3Model?: typeof generateStructured;
  today: () => string;
  /** Tests can replace both model calls with a single fake. */
  summaryWriter?: typeof writeSummaryText;
};

/** What a draft is checked against: its job's fit, or its generic setup. */
export type DraftSource = { job: Job; fit: Fit; setup?: undefined } | { setup: CvSetup; job?: undefined; fit?: undefined };

/**
 * What a draft may cite: its fit's or setup's Claims, the fixed CV parts, and
 * the Claims the user added to it; any CV-eligible Claim for a job CV the agent picked.
 */
export function sourceClaims(source: DraftSource, bank: v2.BankV2, draft: Pick<CvDraft, "relocation" | "added" | "selection">): Set<string> {
  if (!source.setup && draft.selection === "agent") return agentAllowed(bank, draft.relocation);
  const base = source.setup ? allowedFrom(bank, source.setup.claims, draft.relocation) : allowedClaims(bank, source.fit, draft.relocation);
  for (const id of allowedFrom(bank, draft.added ?? [], draft.relocation)) base.add(id);
  return base;
}

/** A step of a draft's life that checks what its lines cite. */
export type CitationStep = "edit" | "review" | "approve" | "export";

/**
 * What a draft may cite at one step. `allowed` is `sourceClaims`. `kept` are
 * Claims outside it that the saved draft already cites (a new fit dropped
 * them): editing keeps them with a warning, so a new fit can't make the draft
 * unsavable, and export lets an approved revision out. Review and approve
 * keep none: such a Claim blocks until the user adds it on purpose or deletes
 * its line. `saved` is the draft as saved, when `draft` is an edit of it.
 */
export function draftCitations(
  step: CitationStep,
  source: DraftSource,
  bank: v2.BankV2,
  draft: CvDraft,
  saved: CvDraft = draft,
): { allowed: Set<string>; kept: Set<string> } {
  const allowed = sourceClaims(source, bank, draft);
  const kept = step === "edit" || step === "export" ? keptClaims(saved, bank, allowed) : new Set<string>();
  return { allowed, kept };
}

/** Approved, CV-eligible Claims a draft may not cite yet: what the user can add to it. */
function addableClaims(bank: v2.BankV2, allowed: Set<string>, cited: Set<string>): { id: string; text: string }[] {
  return [...cvEligible(bank).values()]
    .filter((c) => !allowed.has(c.id) && !cited.has(c.id) && wordingApproved(c))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => ({ id: c.id, text: claimText(c) }));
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
  return { bank: deps.readBank(), source: draftSource(target, deps) };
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
  const { allowed, kept } = draftCitations("edit", source, bank, draft);
  const added = new Set(draft.added ?? []);
  const eligible = cvEligible(bank);
  const cited = draftClaims(draft);
  const forSummary = summaryCitable(bank);
  const claims: Record<string, DraftClaim> = {};
  for (const id of new Set([...allowed, ...cited, ...forSummary])) {
    const c = eligible.get(id);
    claims[id] = c
      ? {
          id,
          text: claimText(c),
          wordings: c.wording ?? [],
          approved: wordingApproved(c),
          allowed: allowed.has(id),
          ...(forSummary.has(id) ? { summary: true as const } : {}),
          ...(added.has(id) ? { added: true as const } : {}),
          ...(kept.has(id) ? { kept: true as const } : {}),
        }
      : { id, text: "", wordings: [], approved: false, allowed: false, missing: true };
  }
  const citedSet = new Set(cited);
  const agent = draft.selection === "agent";
  return {
    draft,
    issues: checkDraft(draft, bank, allowed, kept),
    claims,
    ...(draft.condensed?.length ? { earlier: earlierRolesText(draft) } : {}),
    // The agent picked from the whole bank: everything not cited would be "unused".
    unused: agent ? [] : [...allowed].filter((id) => !citedSet.has(id)),
    addable: agent ? [] : addableClaims(bank, allowed, citedSet),
    fitChecked: source.fit?.checked ?? "",
    title: source.setup ? source.setup.title : `${source.job.title}${source.job.company ? ` · ${source.job.company}` : ""}`,
    ...(review ? { review } : {}),
    ...(exported ? { export: exported } : {}),
    versions: versions.map(({ draft: _draft, ...v }) => v),
  };
}

export function loadDraft(target: string, deps: DraftDeps): DraftView | undefined {
  const selected = bankV3(deps);
  if (selected) {
    const saved = loadSaved(target, deps);
    return saved ? viewV3(target, saved, selected, deps) : undefined;
  }
  const draft = readDraft(target, deps.cvsDir());
  if (!draft) return undefined;
  const { source, bank } = inputs(target, deps);
  const x = extras(target, draft, deps);
  return draftView(draft, source, bank, x.review, x.exported, x.versions);
}

/** Apply the writer and editor output to a job CV. */
async function writtenTop(draft: CvDraft, source: DraftSource & { setup?: undefined }, bank: v2.BankV2, override: ModelOverride, deps: DraftDeps): Promise<CvDraft> {
  const { resolve } = loadCvModelSettings(dataRootOf(deps.cvsDir()));
  const written = await (deps.summaryWriter ?? writeSummaryText)({ job: source.job, fit: source.fit, draft }, bank, summarySettings(resolve, override));
  return withSummary(draft, written, bank, sourceClaims(source, bank, draft));
}

/**
 * A new draft from the job's fit or the setup. For a job CV the summary
 * writer then writes the headline, descriptor and Summary; a
 * generic CV keeps its setup's headline and the Summary Claims it lists.
 * `skeleton`: a job CV with the fixed parts only, for the agent to fill
 * (`selection: "agent"`); no model call, the Summary comes after the lines.
 */
export async function createDraft(
  target: string,
  body: CallBody & { relocation?: unknown; replace?: unknown; skeleton?: unknown },
  deps: DraftDeps,
): Promise<DraftView> {
  const selected = bankV3(deps);
  if (selected) {
    const before = loadSaved(target, deps);
    let draft = build(target, body, selected, deps);
    if (draft.job && !draft.selection && draft.roles.some(r => r.bullets.length))
      draft = await writtenSummary(target, draft, body, selected, deps);
    ensureSameDraft(target, before, deps);
    write(locations(deps).draft(target), draft, { previous: before });
    return viewV3(target, draft, selected, deps);
  }
  const { source, bank } = inputs(target, deps);
  const old = readDraft(target, deps.cvsDir());
  if (old && body.replace !== true) throw new GapError("This CV already has a draft. Draft again only to replace it and lose your edits.", 409);
  if (old && old.revision !== body.revision) throw new GapError("Give the current revision before replacing this Draft.", 409);
  const skeleton = body.skeleton === true;
  if (skeleton && source.setup) throw new GapError("A skeleton is for a job CV: a generic CV's lines come from its setup.", 400);
  const relocation = body.relocation === true;
  const today = deps.today();
  // A generic CV takes its setup's headline; a job CV's comes from the summary writer (this one stays if it can't use the writer's).
  const lead = source.setup ?? defaultSetup(deps.cvsDir());
  const headline = old?.headline || lead?.headline || "";
  const descriptor = old?.descriptor || lead?.descriptor || "";
  // Claims the user added on purpose survive drafting again, and so do the condensed Roles still drafted.
  const added = old?.added ?? [];
  let draft = skeleton
    ? skeletonDraft({ bank, fit: source.fit!, relocation, today, headline, descriptor })
    : source.setup
    ? buildDraft({ bank, setup: source.setup, relocation, today, headline, descriptor, added })
    : buildDraft({ bank, fit: source.fit, requirements: source.job.requirements, relocation, today, headline, descriptor, added });
  if (old) {
    draft.revision = old.revision + 1;
    draft.created = old.created;
    const condensed = (old.condensed ?? []).filter((id) => draft.roles.some((r) => r.role === id));
    if (condensed.length && !condensedProblem({ roles: draft.roles, condensed })) draft.condensed = condensed;
  }
  if (!source.setup && !skeleton) draft = await writtenTop(draft, source, bank, body, deps);
  if (readDraft(target, deps.cvsDir())?.revision !== old?.revision)
    throw new GapError("The Draft changed while drafting. Reload and retry.", 409);
  writeDraft(draft, deps.cvsDir());
  const x = extras(target, draft, deps);
  return draftView(draft, source, bank, x.review, x.exported, x.versions);
}

/**
 * Writes a job CV's headline, descriptor and Summary again and
 * saves them as a new revision; the rest of the draft stays as it is.
 */
export async function rewriteSummary(target: string, body: CallBody, deps: DraftDeps): Promise<DraftView> {
  const selected = bankV3(deps);
  if (selected) {
    const before = requireDraft(target, deps);
    assertRevision(target, before, body, deps);
    const written = await writtenSummary(target, before, body, selected, deps);
    ensureSameDraft(target, before, deps);
    const draft = { ...written, revision: before.revision + 1, edited: deps.today() };
    write(locations(deps).draft(target), draft, { previous: before });
    return viewV3(target, draft, selected, deps);
  }
  const { source, bank } = inputs(target, deps);
  if (source.setup) throw new GapError("The summary writer needs a job: a generic CV's Summary comes from its setup.", 400);
  const old = readDraft(target, deps.cvsDir());
  if (!old) throw new GapError("This CV has no draft yet.", 404);
  if (body.revision !== undefined && body.revision !== old.revision)
    throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  const written = await writtenTop(old, source, bank, body, deps);
  const next: CvDraft = { ...written, revision: old.revision + 1, edited: deps.today() };
  writeDraft(next, deps.cvsDir());
  const x = extras(target, next, deps);
  return draftView(next, source, bank, x.review, x.exported, x.versions);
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

const MAX_PROJECT_NAME = 80;
const MAX_PROJECT_DATES = 40;

function cleanProjects(value: unknown): DraftProject[] {
  if (!Array.isArray(value)) throw new GapError("projects must be a list of projects.", 400);
  return value.map((p, i) => {
    const where = `Project ${i + 1}`;
    const raw = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    const name = cleanHeadline(raw.name, `${where}'s name`);
    if (!name) throw new GapError(`${where} needs a name.`, 400);
    if (name.length > MAX_PROJECT_NAME) throw new GapError(`${where}'s name is longer than ${MAX_PROJECT_NAME} characters.`, 400);
    const dates = cleanHeadline(raw.dates ?? "", `${where}'s dates`);
    if (dates.length > MAX_PROJECT_DATES) throw new GapError(`${where}'s dates are longer than ${MAX_PROJECT_DATES} characters.`, 400);
    const bullets = cleanLines(raw.bullets ?? [], name);
    if (!bullets.length) throw new GapError(`${where} needs at least one line citing its Claims.`, 400);
    return { name, dates, bullets };
  });
}

function cleanCondensed(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((id): id is string => typeof id === "string"))
    throw new GapError("condensed must be a list of Role ids.", 400);
  return [...new Set(value)];
}

const MAX_HEADLINE = 160;

function cleanHeadline(value: unknown, where: string): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length > MAX_HEADLINE) throw new GapError(`${where} is longer than ${MAX_HEADLINE} characters.`, 400);
  if (/<!--|-->|\*\*/.test(text) || text.startsWith("#") || text.startsWith("- ")) throw new GapError(`${where}: plain words only, no Markdown.`, 400);
  return text;
}

/**
 * Saves the page's edits. Lines may change, move, go or come from an unused
 * Claim; the Roles, their headings and dates stay as drafted. Projects may
 * come and go; the oldest heading-only Roles may print as one line. Refused when the
 * draft changed since the page loaded it or a line cites a Claim the fit
 * doesn't allow, the user didn't add, and the saved draft didn't cite already.
 */
export function saveDraft(target: string, body: { revision?: unknown; revisionToken?: unknown; draft?: unknown }, deps: DraftDeps): DraftView {
  const selected = bankV3(deps);
  if (selected) return viewV3(target, save(target, body, selected, deps), selected, deps);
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
  if (edit.projects !== undefined) {
    const projects = cleanProjects(edit.projects);
    delete next.projects;
    if (projects.length) next.projects = projects;
  }
  if (edit.condensed !== undefined) {
    // In the Roles' order; an id that names no Role stays, so the check below refuses it.
    const ids = cleanCondensed(edit.condensed);
    const condensed = [...next.roles.map((r) => r.role).filter((id) => ids.includes(id)), ...ids.filter((id) => !next.roles.some((r) => r.role === id))];
    delete next.condensed;
    if (condensed.length) next.condensed = condensed;
  }
  const condensedError = condensedProblem(next);
  if (condensedError) throw new GapError(condensedError, 400);

  const { allowed, kept } = draftCitations("edit", source, bank, next, old);
  const errors = checkDraft(next, bank, allowed, kept).filter((i) => i.level === "error");
  if (errors.length && next.selection === "agent" && !source.setup)
    throw new GapError(
      errors.map((e) => e.message.replace("Not a Claim this job's fit allows", "Not a Claim this CV may print (CV-eligible; relocation only when asked)")).join(" "),
      400,
    );
  if (errors.length)
    throw new GapError(
      errors.map((e) => e.message.replace("this job's fit allows", source.setup ? "this setup allows" : "this job's fit allows or you added")).join(" ") +
        " Add a Claim to this CV first (claim add) if the user wants it.",
      400,
    );
  writeDraft(next, deps.cvsDir());
  const x = extras(target, next, deps);
  return draftView(next, source, bank, x.review, x.exported, x.versions);
}

const CLAIM_ID = /^CLM-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

function claimChange(target: string, claim: unknown, body: { revision?: unknown }, deps: DraftDeps) {
  if (typeof claim !== "string" || !CLAIM_ID.test(claim)) throw new GapError("Say which Claim: an id like CLM-….", 400);
  const old = readDraft(target, deps.cvsDir());
  if (!old) throw new GapError("This CV has no draft yet.", 404);
  if (body.revision !== undefined && body.revision !== old.revision)
    throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  return { claim, old, ...inputs(target, deps) };
}

/**
 * Adds a bank Claim to one draft on purpose, on the user's say-so: from then on
 * the draft may cite it whatever its fit picks. The Claim must be CV-eligible
 * and its wordings approved. Stored in the draft (`added`), never in the fit.
 * A new revision, so the review must run again; adding no line yet.
 */
export function addDraftClaim(target: string, claim: unknown, body: { revision?: unknown; revisionToken?: unknown }, deps: DraftDeps): DraftView {
  const selected = bankV3(deps);
  if (selected) {
    changeCitation(target, claim, body, true, selected, deps);
    return viewV3(target, requireDraft(target, deps), selected, deps);
  }
  const { claim: id, old, source, bank } = claimChange(target, claim, body, deps);
  if (old.selection === "agent" && !source.setup)
    throw new GapError("This draft's lines were picked from the whole bank: it may cite any CV-eligible Claim already. Add a line instead.", 400);
  const entity = bank.get(id);
  if (!entity || entity.kind !== "claim") throw new GapError(`No Claim ${id} in the bank.`, 404);
  const c = cvEligible(bank).get(id);
  if (!c) throw new GapError(`${id} may not print on a CV (public_cv, or identity and contact).`, 400);
  if (!wordingApproved(c)) throw new GapError(`${id}'s wording is not approved (or changed since). Use the bank-wording skill, then bank approve.`, 400);
  if (old.added?.includes(id)) {
    const x = extras(target, old, deps);
    return draftView(old, source, bank, x.review, x.exported, x.versions);
  }
  const next: CvDraft = { ...old, added: [...(old.added ?? []), id], revision: old.revision + 1, edited: deps.today() };
  writeDraft(next, deps.cvsDir());
  const x = extras(target, next, deps);
  return draftView(next, source, bank, x.review, x.exported, x.versions);
}

/**
 * Takes back a Claim the user added. Lines that cite it stay (kept, with a
 * warning) until they are deleted; the review flags them if the fit lacks it.
 */
export function removeDraftClaim(target: string, claim: unknown, body: { revision?: unknown; revisionToken?: unknown }, deps: DraftDeps): DraftView {
  const selected = bankV3(deps);
  if (selected) {
    changeCitation(target, claim, body, false, selected, deps);
    return viewV3(target, requireDraft(target, deps), selected, deps);
  }
  const { claim: id, old, source, bank } = claimChange(target, claim, body, deps);
  if (!old.added?.includes(id)) throw new GapError(`${id} was not added to this CV.`, 404);
  const rest = old.added.filter((x) => x !== id);
  const { added: _added, ...base } = old;
  const next: CvDraft = { ...base, ...(rest.length ? { added: rest } : {}), revision: old.revision + 1, edited: deps.today() };
  writeDraft(next, deps.cvsDir());
  const x = extras(target, next, deps);
  return draftView(next, source, bank, x.review, x.exported, x.versions);
}
