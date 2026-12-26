import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, type EntityFile } from "./entity-file.ts";
import { cvsDir, markdownToDraft, type CvDraft } from "./cv-draft.ts";
import type { ExportFormat } from "./cv-export.ts";
import type { JudgeFinding } from "./cv-review.ts";
import { fieldList, fieldText } from "./fields.ts";

/**
 * An approved revision of a CV, and the reader for the CVs sent before the
 * bank's current format. Those files are history: nothing writes them, and
 * the Claims they cite are not in the bank.
 *
 *   cvs/versions/CV-<x>-r<n>.md     kind cv-version: cv, revision, approved,
 *                                   reviewed (the review's date), model,
 *                                   accepted (judge flags you approved over),
 *                                   sent, template, application.
 *                                   Body: the draft as it was approved.
 *   cvs/versions/CV-<x>-r<n>.docx   the files you sent
 *   cvs/versions/CV-<x>-r<n>.pdf
 *
 * The CV app keeps current revisions in cvs/v3/ (apps/cv/src/v3/history.ts).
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
  /** The applications/ folder the sent PDF was copied to. */
  application?: string;
};

export function versionsDir(cvs: string = cvsDir()): string {
  return join(cvs, "versions");
}

export function cvVersionId(cvId: string, revision: number): string {
  return `${cvId}-r${revision}`;
}

export function versionFile(cvId: string, revision: number, format: ExportFormat, cvs: string = cvsDir()): string {
  return join(versionsDir(cvs), `${cvVersionId(cvId, revision)}.${format}`);
}

const SEP = " | ";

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
