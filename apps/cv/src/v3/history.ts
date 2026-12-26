import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { cvDraftId, cvExportId, cvVersionId, EXPORT_FORMATS, exportFileName, fitId, readJob, readVersions, v3,
  type CvDraft, type CvExport, type CvVersion, type ExportFormat } from "@career/core";
import { GapError } from "@career/gap-checker";
import { copyExact, applicationFolder, applicationsRoot, type ApplicationDeps } from "../application.ts";
import type { DraftDeps } from "../draft.ts";
import type { ExportDeps } from "../export.ts";
import type { DraftView } from "../view.ts";
import { assertRevision, loadSaved, requireDraft, viewBase } from "./draft.ts";
import { exactFacts, support } from "./evidence.ts";
import { activeWordings, setupFor } from "./material.ts";
import { binding, type BoundReview, type CallBody } from "./models.ts";
import { children, digest, locations, read, validTarget, write } from "./store.ts";

type Bank = v3.Snapshot;
type Approval = {
  template: string;
  version: CvVersion;
  historical: ReturnType<typeof binding>["record"];
  binding: string;
  review: BoundReview;
  title: { title: string; company?: string };
  commit?: string;
};
type SavedApproval = { approval: Approval; digest: string };
type Export = CvExport & { files: Record<ExportFormat, string>; approval: string; digest: string };
type Sent = { date: string; application?: string; exportDigest: string };

function hashFile(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function gitRevision(root: string, inputs: string[]) {
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 << 20 });
  try {
    if (realpathSync(git("rev-parse", "--show-toplevel").toString().trim()) !== realpathSync(root)) return;
    const commit = git("rev-parse", "--verify", "HEAD").toString().trim();
    for (const file of new Set(inputs)) {
      const path = relative(root, file);
      if (!path || path.startsWith("../") || !git("show", commit + ":" + path).equals(readFileSync(file))) return;
    }
    return commit;
  } catch { return; }
}

function revisionInfo(target: string, revision: number, deps: DraftDeps) {
  const dir = locations(deps).revision(target, revision);
  const saved = read<SavedApproval>(join(dir, "approved.json"));
  if (saved === undefined) return undefined;
  if (!saved || saved.digest !== digest(saved.approval) || saved.approval.binding !== digest(saved.approval.historical) ||
      saved.approval.version.revision !== revision || digest(saved.approval.version.draft) !== digest(saved.approval.historical.draft) ||
      saved.approval.review.reviewDigest !== digest(saved.approval.review.review))
    throw new GapError("The saved approval or its evidence does not match its digest.", 409);
  return { ...saved, dir };
}

function exportInfo(target: string, revision: number, deps: DraftDeps) {
  const history = revisionInfo(target, revision, deps);
  if (!history) return undefined;
  const path = join(history.dir, "export");
  const saved = read<Export>(join(path, "export.json"));
  if (saved === undefined) return undefined;
  if (!saved) throw new GapError("Damaged export record.", 409);
  const { digest: stamp, ...content } = saved;
  if (stamp !== digest(content) || saved.approval !== history.digest)
    throw new GapError("The saved export does not match the approval.", 409);
  return { ...history, exported: saved, path };
}

/**
 * Approves the current revision: it needs a review of exactly this text and
 * evidence with no code finding. A judge flag blocks too, unless you accept it.
 * Keeps an immutable copy of the revision, its evidence and its template.
 */
export async function approveRevision(target: string, body: CallBody & { accept?: unknown; reviewDigest?: unknown }, deps: ExportDeps) {
  const bank = deps.readBank();
  const draft = requireDraft(target, deps);
  assertRevision(target, draft, body, deps);
  if (revisionInfo(target, draft.revision, deps)) throw new GapError("This Revision already has an approval. Save a new Revision to change it.", 409);
  const review = read<BoundReview>(locations(deps).review(target));
  const ctx = binding(draft, target, bank, deps);
  if (!review || review.binding !== ctx.digest || review.reviewDigest !== digest(review.review) ||
    body.reviewDigest !== undefined && body.reviewDigest !== review.reviewDigest)
    throw new GapError("Review this exact Revision and its current evidence before approving.", 409);
  if (review.review.code.length || ctx.record.checked.length)
    throw new GapError("Fix the code findings before approval.", 409);
  const accept = Array.isArray(body.accept) ? body.accept : [];
  if (review.review.judge.some(f => !accept.includes(f.at))) throw new GapError("Resolve each Judge flag before approving.", 409);
  const { templates, default: fallback } = await deps.renderer.templates();
  const template = body.template ?? fallback;
  if (typeof template !== "string" || !templates.some(t => t.id === template)) throw new GapError("Choose an available template.", 400);
  const latest = deps.readBank();
  const current = loadSaved(target, deps);
  if (!current || latest.dir !== bank.dir || binding(current, target, latest, deps).digest !== ctx.digest ||
      digest(read<BoundReview>(locations(deps).review(target))) !== digest(review) || revisionInfo(target, draft.revision, deps))
    throw new GapError("The Draft, Review or support changed during approval. Review again.", 409);
  const title = ctx.p.source.job ? { title: ctx.p.source.job.title, company: ctx.p.source.job.company } : { title: ctx.p.source.title };
  const version: CvVersion = {
    id: cvVersionId(draft.id, draft.revision), cv: draft.id, revision: draft.revision, approved: deps.today(),
    reviewed: review.review.checked, model: review.review.model, accepted: review.review.judge, template, draft,
  };
  const ids = new Set(ctx.record.evidence.flatMap(f => [f.citation.id, ...f.sources.map(s => s.id),
    ...f.related.flatMap(r => [r.citation.id, ...r.sources.map(s => s.id)]), ...f.routes.flatMap(r => [r.from, r.to])]));
  const paths = [...ids].flatMap(id => {
    const entity = latest.knowledge.get(id);
    const f = entity.frontmatter;
    const attachment = f.kind === "source" && f.locator?.startsWith("attachments/") &&
      !f.locator.split("/").includes("..") ? [join(latest.dir, f.locator)] : [];
    return [join(latest.dir, v3.entityPath(entity)), ...attachment];
  });
  const loc = locations(deps);
  const applicable = [loc.draft(target), loc.review(target), join(latest.dir, "bank.md"), ...paths,
    ...(ctx.record.wordings.length ? [loc.wordings] : []),
    ...(ctx.p.source.setup ? [join(loc.setups, target + ".json")] : [join(deps.jobsDir(), target + ".md")]),
    ...(draft.job && !draft.selection && ctx.p.source.fit ? [join(deps.fitsDir(), fitId(target) + ".json")] : [])];
  const commit = gitRevision(loc.data, applicable);
  const approval: Approval = { template, version, historical: ctx.record, binding: ctx.digest, review, title, ...(commit && { commit }) };
  write(join(loc.revision(target, draft.revision), "approved.json"),
    { approval, digest: digest(approval) } satisfies SavedApproval, { create: true });
  return version;
}

function checkCurrentSupport(target: string, history: NonNullable<ReturnType<typeof revisionInfo>>, deps: DraftDeps, bank = deps.readBank()) {
  const draft = loadSaved(target, deps);
  const { approval } = history;
  const source = draft?.job ? readJob(target, deps.jobsDir()) : setupFor(target, deps);
  const title = source && { title: source.title, ...("company" in source && { company: source.company }) };
  if (!draft || digest(draft) !== digest(approval.version.draft) || digest(title) !== digest(approval.title))
    throw new GapError("Evidence or selection changed. Review and approve a new Revision before export.", 409);
  const current = support(bank, exactFacts(bank, approval.historical.evidence.map(f => f.citation)));
  const currentWordings = new Map(activeWordings(bank, deps).map(w => [w.id, w]));
  if (digest(current) !== digest(approval.historical.evidence) ||
      approval.historical.wordings.some(w => digest(currentWordings.get(w.id)) !== digest(w)))
    throw new GapError("Evidence or Wording approval changed. Review and approve a new Revision before export.", 409);
}

function verifyFile(saved: NonNullable<ReturnType<typeof exportInfo>>, format: ExportFormat) {
  const path = join(saved.path, "cv." + format);
  if (!existsSync(path) || hashFile(path) !== saved.exported.files[format])
    throw new GapError("The archived " + format.toUpperCase() + " differs from the original export.", 409);
  return path;
}

function applicationCopies(saved: NonNullable<ReturnType<typeof exportInfo>>, deps: ExportDeps) {
  const { draft, revision } = saved.approval.version;
  const folder = draft.job && applicationFolder(saved.approval.title, deps);
  if (!folder) return;
  const path = join(applicationsRoot(deps), folder);
  for (const format of EXPORT_FORMATS)
    copyExact(verifyFile(saved, format), path, exportFileName(draft, saved.approval.title, format), revision);
}

/** Renders an approved revision once and keeps its files. A later export returns the same files. */
export async function exportSavedDraft(target: string, body: { revision?: unknown; template?: unknown; revisionToken?: unknown }, deps: ExportDeps) {
  const draft = requireDraft(target, deps);
  assertRevision(target, draft, { ...body, revision: body.revision === undefined ? draft.revision : body.revision }, deps);
  const history = revisionInfo(target, draft.revision, deps);
  if (!history) throw new GapError("Approve this Revision and its template before export.", 409);
  if (body.template !== undefined && body.template !== history.approval.template)
    throw new GapError("This Revision was approved with another template.", 409);
  const already = exportInfo(target, draft.revision, deps);
  if (already) {
    for (const format of EXPORT_FORMATS) verifyFile(already, format);
    checkCurrentSupport(target, already, deps);
    applicationCopies(already, deps);
    return already.exported;
  }
  checkCurrentSupport(target, history, deps);
  const work = mkdtempSync(join(history.dir, ".render-"));
  const files = { docx: join(work, "cv.docx"), pdf: join(work, "cv.pdf") };
  try {
    const input = join(work, "input.md");
    writeFileSync(input, history.approval.historical.render, { mode: 0o600 });
    try { await deps.renderer.render({ input, template: history.approval.template, ...files }); }
    catch { throw new GapError("The CV renderer failed. Its previous files are still available.", 422); }
    checkCurrentSupport(target, history, deps);
    if (exportInfo(target, draft.revision, deps)) throw new GapError("Another export finished. Download the saved files.", 409);
    const checksums = { docx: hashFile(files.docx), pdf: hashFile(files.pdf) };
    const output: Omit<Export, "digest"> = { id: cvExportId(target), cv: draft.id, revision: draft.revision, template: history.approval.template,
      exported: deps.today(), files: checksums, approval: history.digest };
    write(join(work, "export.json"), { ...output, digest: digest(output) });
    renameSync(work, join(history.dir, "export"));
    applicationCopies(exportInfo(target, draft.revision, deps)!, deps);
    return { ...output, digest: digest(output) };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

/** A revision's exported file, checked against its digest, with the name it should get. */
export function exportedVersion(target: string, revision: number, format: ExportFormat, deps: DraftDeps) {
  const saved = exportInfo(target, revision, deps);
  if (!saved) throw new GapError("This Revision has no saved export.", 404);
  return {
    path: verifyFile(saved, format),
    name: exportFileName(saved.approval.version.draft, saved.approval.title, format).replace(/(\.[^.]+)$/, "_r" + revision + "$1"),
  };
}

/**
 * Marks an exported revision sent. With an application folder, its PDF is also
 * copied there and the folder's `accepted` pointer names it.
 */
export function markSent(target: string, body: { revision?: unknown; application?: unknown }, deps: DraftDeps & ApplicationDeps) {
  if (typeof body.revision !== "number") throw new GapError("Say which exported Revision was sent.", 400);
  const saved = exportInfo(target, body.revision, deps);
  if (!saved) throw new GapError("Export this approved Revision first.", 409);
  const sentPath = join(saved.dir, "sent.json");
  if (existsSync(sentPath)) throw new GapError("This Revision is already marked sent.", 409);
  const pdf = verifyFile(saved, "pdf");
  verifyFile(saved, "docx");
  let application: string | undefined;
  if (body.application !== undefined && body.application !== "") {
    if (typeof body.application !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(body.application))
      throw new GapError("Choose an existing application folder.", 400);
    application = body.application;
    const folder = join(applicationsRoot(deps), application);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new GapError("No matching application folder.", 404);
    const name = copyExact(pdf, folder, exportFileName(saved.approval.version.draft, saved.approval.title, "pdf"), body.revision);
    writeFileSync(join(folder, "accepted"), ["kind: cv-accepted", "revision: " + body.revision,
      "draft: " + relative(folder, join(saved.dir, "export", "input.md")), "cv: " + name, ""].join("\n"));
  }
  const sent: Sent = { date: deps.today(), application, exportDigest: saved.exported.digest };
  write(sentPath, sent, { create: true });
  return { ...saved.approval.version, sent: sent.date, application };
}

function scanHistory(target: string, deps: DraftDeps) {
  const damaged: number[] = [];
  const versions = children(locations(deps).revisions(target)).flatMap(e => {
    if (!e.isDirectory() || !/^\d+$/.test(e.name)) return [];
    const revision = Number(e.name);
    try {
      const saved = revisionInfo(target, revision, deps);
      if (!saved) return [];
      const sent = read<Sent>(join(saved.dir, "sent.json"));
      const exported = exportInfo(target, revision, deps)?.exported;
      if (sent !== undefined && (!sent?.date || !exported || exported.digest !== sent.exportDigest))
        throw new GapError("Damaged sent record.", 409);
      return [{ ...saved.approval.version, exported: !!exported, ...(sent && { sent: sent.date, application: sent.application }) }];
    } catch {
      damaged.push(revision);
      return [];
    }
  }).sort((a, b) => b.revision - a.revision);
  return { versions, damaged };
}

export function savedVersions(target: string, deps: DraftDeps) {
  return scanHistory(target, deps).versions;
}

/** One approved revision with the evidence it used. Never reads the bank. */
export function approvedRevision(target: string, revision: number, deps: DraftDeps) {
  const saved = revisionInfo(target, revision, deps);
  if (!saved) throw new GapError("No approved Revision " + revision, 404);
  return { ...saved.approval, digest: saved.digest };
}

/** Every approved and sent revision, CVs sent before the current bank format (`legacy`) included. */
export function listHistory(target: string, deps: DraftDeps) {
  validTarget(target);
  const { versions, damaged } = scanHistory(target, deps);
  return [
    ...damaged.map(revision => ({ id: cvVersionId(cvDraftId(target), revision), revision, damaged: true as const })),
    ...versions.map(({ draft: _draft, ...version }) => version),
    ...readVersions(cvDraftId(target), deps.cvsDir()).map(({ draft: _draft, ...version }) => ({
      ...version, legacy: true as const, exported: !!version.sent,
    })),
  ];
}

/** A draft as the page and the CLI show it, with its review, export and versions. */
export function draftView(target: string, draft: CvDraft, bank: Bank, deps: DraftDeps): DraftView {
  const base = viewBase(target, draft, bank, deps);
  const review = read<BoundReview>(locations(deps).review(target));
  const current = review && review.binding === binding(draft, target, bank, deps).digest &&
    review.reviewDigest === digest(review.review);
  const { versions, damaged } = scanHistory(target, deps);
  const broken = damaged.includes(draft.revision);
  const exported = broken ? undefined : exportInfo(target, draft.revision, deps)?.exported;
  const approval = !broken && !exported && revisionInfo(target, draft.revision, deps);
  let exportBlocked = broken ? "The saved Revision is damaged." : undefined;
  if (approval) {
    try { checkCurrentSupport(target, approval, deps, bank); }
    catch (error) { exportBlocked = (error as Error).message; }
  }
  return { ...base, review: current ? review.review : undefined, ...(review && !current && { reviewStale: true as const }),
    ...(current && { reviewDigest: review.reviewDigest }),
    export: exported, exportBlocked,
    versions: versions.map(({ draft: _draft, ...version }) => version) };
}
