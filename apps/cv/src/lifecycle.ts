import { copyFileSync, existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  checkDraft,
  cvDraftId,
  cvsFolder,
  cvVersionId,
  EXPORT_FORMATS,
  exportFileName,
  exportPath,
  readDraft,
  readExport,
  readJob,
  readSetup,
  readReview,
  readVersion,
  versionFile,
  writeVersion,
  type CvVersion,
  type ExportFormat,
} from "@career/core";
import { GapError } from "@career/gap-checker";
import { draftCitations, draftSource, type DraftDeps } from "./draft.ts";
import { type ExportDeps } from "./export.ts";
import { applicationsRoot, copyExact } from "./application.ts";
import { bankV3, locations, validTarget } from "./v3/store.ts";
import { approveV3, markSentV3, versionFileV3 } from "./v3/history.ts";
import type { CallBody } from "./v3/models.ts";

/**
 * Approve and mark sent (roadmap 1.7), which replace Career Tracker's
 * `approve` and `accept`.
 *
 * Approve: the current revision needs a review of that revision with no code
 * finding. A judge flag blocks too, unless you accept it: you read it,
 * disagree, and approve anyway; the version records which flags you accepted.
 * Approving keeps a copy of the revision in cvs/versions/.
 *
 * Export then renders only an approved revision. Mark sent: the approved,
 * exported revision went out. Its DOCX and PDF are copied beside the version,
 * so later exports don't replace them. With an application folder, the PDF is
 * also copied into applications/<folder>/ and its `accepted` pointer names it,
 * so Career Tracker's dashboard and interview packs keep finding the CV that
 * was sent until the Applications app (roadmap phase 2) takes over.
 */

export type SentDeps = DraftDeps & {
  /** applications/ in the data folder. */
  applicationsDir?: () => string;
};

const revisionOf = (body: { revision?: unknown }, current: number): number => {
  if (typeof body.revision !== "number") throw new GapError("Say which revision: the page sends the one it shows.", 400);
  if (body.revision !== current) throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  return body.revision;
};

export function approveDraft(target: string, body: { revision?: unknown; accept?: unknown }, deps: DraftDeps): CvVersion {
  const bank = deps.readBank();
  const dir = deps.cvsDir();
  const draft = readDraft(target, dir);
  if (!draft) throw new GapError("This CV has no draft yet.", 404);
  const revision = revisionOf(body, draft.revision);
  const existing = readVersion(draft.id, revision, dir);
  if (existing) return existing;

  const review = readReview(target, dir);
  if (!review || review.revision !== revision) throw new GapError(`Review revision ${revision} first: approving needs its review.`, 409);
  if (review.code.length)
    throw new GapError(
      `The code check found ${review.code.length} ${review.code.length === 1 ? "problem" : "problems"}: fix ${review.code.length === 1 ? "it" : "them"} first. Exact facts (Claims, ids, headings, dates, numbers) can't be approved over.`,
      409,
    );
  const accept = Array.isArray(body.accept) ? body.accept.filter((x): x is string => typeof x === "string") : [];
  const open = review.judge.filter((f) => !accept.includes(f.at));
  if (open.length)
    throw new GapError(
      `The judge flagged ${open.length} ${open.length === 1 ? "line" : "lines"}: fix ${open.length === 1 ? "it" : "them"}, or accept each flag you disagree with (${open.map((f) => f.at).join(", ")}).`,
      409,
    );
  const source = draftSource(target, deps);
  const { allowed, kept } = draftCitations("approve", source, bank, draft);
  const errors = checkDraft(draft, bank, allowed, kept).filter((i) => i.level === "error");
  if (errors.length) throw new GapError(`Fix the draft first: ${errors.map((e) => e.message).join(" ")}`, 409);

  const version: CvVersion = {
    id: cvVersionId(draft.id, revision),
    cv: draft.id,
    revision,
    approved: deps.today(),
    reviewed: review.checked,
    ...(review.model ? { model: review.model } : {}),
    accepted: review.judge,
    draft,
  };
  writeVersion(version, dir);
  return version;
}

export async function approveRevision(target: string, body: CallBody & { accept?: unknown; reviewDigest?: unknown }, deps: ExportDeps) {
  const selected = bankV3(deps);
  return selected ? approveV3(target, body, selected, deps) : approveDraft(target, body, deps);
}

const APPLICATION = /^[a-z0-9][a-z0-9._-]*$/;


/** Company folders under applications/, for the page's "copy to" list. */
export function listApplications(deps: SentDeps): string[] {
  const root = applicationsRoot(deps);
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && APPLICATION.test(e.name))
    .map((e) => e.name)
    .sort();
}

export function markSent(target: string, body: { revision?: unknown; application?: unknown; generation?: unknown }, deps: SentDeps): CvVersion {
  validTarget(target);
  const revision = body.revision;
  if (typeof revision !== "number") throw new GapError("Give the exported Revision.", 400);
  const dir = deps.cvsDir();
  const hasV3 = existsSync(join(locations(deps).revision(target, revision), "export", "export.json"));
  const hasV2 = readExport(target, dir)?.revision === revision;
  if (!body.generation && hasV3 && hasV2) throw new GapError("Select --legacy or --v3 for this Revision.", 409);
  if (body.generation === "v3" || (!body.generation && (hasV3 || !hasV2 && bankV3(deps))))
    return markSentV3(target, body, deps);
  if (body.generation && body.generation !== "v2") throw new GapError("Choose v2 or v3.", 400);
  const version = readVersion(cvDraftId(target), revision, dir);
  if (!version) throw new GapError(`Approve revision ${revision} first.`, 409);
  const draft = version.draft;
  if (version.sent) throw new GapError(`Revision ${revision} was already marked sent on ${version.sent}.`, 409);
  const exported = readExport(target, dir);
  if (!exported || exported.revision !== revision || !EXPORT_FORMATS.every((f) => existsSync(exportPath(draft, f, dir))))
    throw new GapError(`Export revision ${revision} first: marking it sent keeps the files you sent.`, 409);

  let application: string | undefined;
  let folder: string | undefined;
  if (body.application !== undefined && body.application !== "") {
    if (typeof body.application !== "string" || !APPLICATION.test(body.application)) throw new GapError("An application folder is a name like acme-games.", 400);
    folder = join(applicationsRoot(deps), body.application);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new GapError(`No folder applications/${body.application}.`, 400);
    application = body.application;
  }

  for (const f of EXPORT_FORMATS) copyFileSync(exportPath(draft, f, dir), versionFile(draft.id, revision, f, dir));
  const sent: CvVersion = { ...version, sent: deps.today(), template: exported.template, ...(application ? { application } : {}) };
  writeVersion(sent, dir);

  if (folder) {
    const pdf = versionFile(draft.id, revision, "pdf", dir);
    const source = draft.job ? readJob(target, deps.jobsDir()) : readSetup(target, dir);
    const name = copyExact(pdf, folder, exportFileName(draft, source ?? { title: target }, "pdf"), revision);
    const pointer = [
      "kind: cv-accepted",
      `revision: ${revision}`,
      `draft: ${relative(folder, join(cvsFolder(dir).versions, `${sent.id}.md`))}`,
      `cv: ${name}`,
      "",
    ].join("\n");
    writeFileSync(join(folder, "accepted"), pointer);
  }
  return sent;
}

/** A sent version's file, with the name it should get. */
export function versionDownload(target: string, revision: number, format: ExportFormat, deps: DraftDeps,
  generation?: "v2" | "v3"): { path: string; name: string } {
  validTarget(target);
  if (generation === "v3") return versionFileV3(target, revision, format, deps);
  const dir = deps.cvsDir();
  const id = cvDraftId(target);
  const version = readVersion(id, revision, dir);
  const hasV3 = existsSync(join(locations(deps).revision(target, revision), "export", "export.json"));
  const liveExport = version && !version.sent && readExport(target, dir)?.revision === revision &&
    (generation === "v2" || !hasV3 && bankV3(deps));
  if (generation !== "v2" && hasV3 && !version?.sent && !liveExport)
    return versionFileV3(target, revision, format, deps);
  if (!generation && hasV3) {
    let selected: ReturnType<typeof bankV3>;
    try { selected = bankV3(deps); }
    catch { throw new GapError("Both formats have this Revision. Select v2 or v3 for the download.", 409); }
    if (selected) return versionFileV3(target, revision, format, deps);
  }
  const path = version && !version.sent && liveExport ? exportPath(version.draft, format, dir) : versionFile(id, revision, format, dir);
  if (!version || (!version.sent && !liveExport) || !existsSync(path)) throw new GapError(`Revision ${revision} has no sent ${format.toUpperCase()}.`, 404);
  const source = target.startsWith("SETUP-") ? readSetup(target, dir) : readJob(target, deps.jobsDir());
  const name = exportFileName(version.draft, source ?? { title: target }, format).replace(new RegExp(`\\.${format}$`), `_r${revision}.${format}`);
  return { path, name };
}
