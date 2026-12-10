import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./bank-v2/file.ts";
import { cvsDir, draftToMarkdown, markdownToDraft, type CvDraft } from "./cv-draft.ts";
import type { ExportFormat } from "./cv-export.ts";
import type { JudgeFinding } from "./cv-review.ts";
import { cvsFolder } from "./data-folder.ts";
import { fieldList, fieldText } from "./fields.ts";

/**
 * CV versions (roadmap 1.7). Approving a revision of a draft keeps a copy of
 * it; marking it sent adds the date and keeps the exact files that went out.
 * The draft itself goes on changing; its versions don't.
 *
 *   cvs/versions/CV-<x>-r<n>.md     kind cv-version: cv, revision, approved,
 *                                   reviewed (the review's date), model,
 *                                   accepted (judge flags you approved over),
 *                                   then once sent: sent, template, application.
 *                                   Body: the draft as it was approved.
 *   cvs/versions/CV-<x>-r<n>.docx   the files you sent, copied on "mark sent"
 *   cvs/versions/CV-<x>-r<n>.pdf
 */

export type CvVersion = {
  id: string;
  cv: string;
  revision: number;
  approved: string;
  reviewed: string;
  model?: string;
  /** The judge's flags you disagreed with and approved anyway. */
  accepted: JudgeFinding[];
  /** The draft as approved: lines, citations, headline. */
  draft: CvDraft;
  sent?: string;
  /** The template of the sent files. */
  template?: string;
  /** The applications/ folder the sent PDF was copied to, for Career Tracker's dashboard. */
  application?: string;
};

export function versionsDir(cvs: string = cvsDir()): string {
  return cvsFolder(cvs).versions;
}

export function cvVersionId(cvId: string, revision: number): string {
  return `${cvId}-r${revision}`;
}

export function versionFile(cvId: string, revision: number, format: ExportFormat, cvs: string = cvsDir()): string {
  return join(versionsDir(cvs), `${cvVersionId(cvId, revision)}.${format}`);
}

const ORDER = ["cv", "revision", "approved", "reviewed", "model", "accepted", "sent", "template", "application", "job", "setup", "fit", "condensed", "relocation", "headline", "descriptor", "created", "edited"] as const;
const SEP = " | ";

export function versionToEntity(v: CvVersion): EntityFile {
  const d = v.draft;
  const fields: Fields = { cv: v.cv, revision: String(v.revision), approved: v.approved, reviewed: v.reviewed };
  if (v.model) fields.model = v.model;
  if (v.accepted.length) fields.accepted = v.accepted.map((f) => [f.at, f.reason.replaceAll(SEP, " / "), f.text].join(SEP));
  if (v.sent) fields.sent = v.sent;
  if (v.template) fields.template = v.template;
  if (v.application) fields.application = v.application;
  // The draft's own fields, so the copy reads back as the draft it was.
  if (d.job) fields.job = d.job;
  if (d.setup) fields.setup = d.setup;
  if (d.fit) fields.fit = d.fit;
  if (d.condensed?.length) fields.condensed = d.condensed;
  fields.relocation = String(d.relocation);
  if (d.headline) fields.headline = d.headline;
  if (d.descriptor) fields.descriptor = d.descriptor;
  fields.created = d.created;
  fields.edited = d.edited;
  return { id: v.id, kind: "cv-version", fields, body: draftToMarkdown(d) };
}

export function entityToVersion(e: EntityFile): CvVersion {
  const f = e.fields;
  const revision = Number(fieldText(f.revision)) || 0;
  const cv = fieldText(f.cv);
  const draft = markdownToDraft(
    {
      id: cv,
      job: fieldText(f.job),
      setup: fieldText(f.setup),
      fit: fieldText(f.fit),
      ...(fieldList(f.condensed).length ? { condensed: fieldList(f.condensed) } : {}),
      headline: fieldText(f.headline),
      descriptor: fieldText(f.descriptor),
      relocation: fieldText(f.relocation) === "true",
      revision,
      created: fieldText(f.created),
      edited: fieldText(f.edited),
    },
    e.body,
  );
  return {
    id: e.id,
    cv,
    revision,
    approved: fieldText(f.approved),
    reviewed: fieldText(f.reviewed),
    ...(fieldText(f.model) ? { model: fieldText(f.model) } : {}),
    accepted: fieldList(f.accepted).map((s) => {
      const [at = "", reason = "", ...rest] = s.split(SEP);
      return { at, reason, text: rest.join(SEP) };
    }),
    draft,
    ...(fieldText(f.sent) ? { sent: fieldText(f.sent) } : {}),
    ...(fieldText(f.template) ? { template: fieldText(f.template) } : {}),
    ...(fieldText(f.application) ? { application: fieldText(f.application) } : {}),
  };
}

export function readVersion(cvId: string, revision: number, cvs: string = cvsDir()): CvVersion | undefined {
  const path = join(versionsDir(cvs), `${cvVersionId(cvId, revision)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "cv-version" ? entityToVersion(entity) : undefined;
}

/** A CV's versions, newest revision first. */
export function readVersions(cvId: string, cvs: string = cvsDir()): CvVersion[] {
  const dir = versionsDir(cvs);
  if (!existsSync(dir)) return [];
  const own = new RegExp(`^${cvId}-r(\\d+)\\.md$`);
  return readdirSync(dir)
    .map((f) => f.match(own))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => readVersion(cvId, Number(m[1]), cvs))
    .filter((v): v is CvVersion => !!v)
    .sort((a, b) => b.revision - a.revision);
}

export function writeVersion(v: CvVersion, cvs: string = cvsDir()): string {
  const dir = versionsDir(cvs);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${v.id}.md`);
  writeFileSync(path, serializeEntity(versionToEntity(v), { fieldOrder: ORDER }));
  return path;
}
