import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Value } from "./bank-v2/file.ts";
import { cvsDir, draftToMarkdown, targetSlug, type CvDraft } from "./cv-draft.ts";

/**
 * Exported CVs (roadmap 1.6). The CV app renders a job's draft through the
 * Python renderer in tools/cv-render (Career Tracker's ATS layout) and keeps
 * the latest export beside the draft:
 *
 *   cvs/CV-<job>.docx, cvs/CV-<job>.pdf   the files
 *   cvs/EXPORT-<job>.md                   kind cv-export: cv, revision (of the
 *                                         draft it rendered), template, exported,
 *                                         and the copies it put in the job's
 *                                         application folder (application, copied)
 *
 * An export of an older revision is out of date.
 */

export type CvExport = {
  id: string;
  cv: string;
  revision: number;
  template: string;
  exported: string;
  /** The applications/ folder the export copied its files into, if any. */
  application?: string;
  /** The file names it wrote there. */
  copied?: string[];
};

export type ExportFormat = "docx" | "pdf";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["docx", "pdf"];

export function cvExportId(target: string): string {
  return `EXPORT-${targetSlug(target)}`;
}

/** Where a job's exported file sits: cvs/CV-<job>.docx or .pdf. */
export function exportPath(draft: Pick<CvDraft, "id">, format: ExportFormat, dir: string = cvsDir()): string {
  return join(dir, `${draft.id}.${format}`);
}

/**
 * What the renderer reads: the draft as Markdown under a small front matter.
 * The renderer drops the HTML comments (the cited ids), so only the CV's own
 * words print. Career Tracker's renderer reads the same text the same way.
 */
export function renderInput(draft: CvDraft): string {
  return `---\nid: ${draft.id}\nrevision: ${draft.revision}\n---\n\n${withHeadline(draft, draftToMarkdown(draft, { printed: true }))}\n`;
}

/**
 * The headline and descriptor go under the name, as Career Tracker printed
 * them: `**headline**`, then the descriptor line, then the contact lines.
 */
export function withHeadline(draft: Pick<CvDraft, "headline" | "descriptor">, markdown: string): string {
  const extra = [draft.headline && `**${draft.headline}**`, draft.descriptor].filter(Boolean);
  if (!extra.length) return markdown;
  const [name = "", ...rest] = markdown.split("\n");
  return [name, ...extra, ...rest].join("\n");
}

/**
 * The name a downloaded file gets, after Career Tracker's
 * `<First>_<Last>_<Company>_<Title>_CV.pdf`, the name from the draft's first
 * header line (the bank's identity): name, company and job title with
 * every run of other characters turned into one underscore.
 */
export function exportFileName(
  draft: Pick<CvDraft, "header">,
  job: { title: string; company?: string },
  format: ExportFormat,
  /** "Letter" for a cover letter (roadmap 1.8), as Career Tracker named it. */
  kind: "CV" | "Letter" = "CV",
): string {
  const words = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  const name = draft.header[0]?.text ?? "";
  const parts = [name, job.company ?? "", job.title].map(words).filter(Boolean);
  return `${[...parts, kind].join("_")}.${format}`;
}

const ORDER = ["cv", "revision", "template", "exported", "application", "copied"] as const;

const text = (v: Value | undefined): string => (typeof v === "string" ? v : "");

export function exportToEntity(e: CvExport): EntityFile {
  return {
    id: e.id,
    kind: e.cv.startsWith("LETTER-") ? "letter-export" : "cv-export",
    fields: {
      cv: e.cv,
      revision: String(e.revision),
      template: e.template,
      exported: e.exported,
      ...(e.application ? { application: e.application, copied: e.copied ?? [] } : {}),
    },
    body: `${e.cv} revision ${e.revision}, exported ${e.exported} with the ${e.template} template as ${e.cv}.docx and ${e.cv}.pdf.`,
  };
}

export function entityToExport(entity: EntityFile): CvExport {
  const f = entity.fields;
  return {
    id: entity.id,
    cv: text(f.cv),
    revision: Number(text(f.revision)) || 0,
    template: text(f.template),
    exported: text(f.exported),
    ...(text(f.application) ? { application: text(f.application), copied: Array.isArray(f.copied) ? f.copied : [] } : {}),
  };
}

export function readExport(jobId: string, dir: string = cvsDir()): CvExport | undefined {
  const path = join(dir, `${cvExportId(jobId)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "cv-export" || entity.kind === "letter-export" ? entityToExport(entity) : undefined;
}

export function writeExport(e: CvExport, dir: string = cvsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${e.id}.md`);
  writeFileSync(path, serializeEntity(exportToEntity(e), { fieldOrder: ORDER }));
  return path;
}
