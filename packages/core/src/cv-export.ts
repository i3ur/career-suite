import { draftToMarkdown, targetSlug, type CvDraft } from "./cv-draft.ts";

/**
 * Exported CVs. The CV app renders an approved revision through the Python
 * renderer in tools/cv-render and keeps the files with that revision
 * (apps/cv/src/v3/history.ts).
 */

export type CvExport = {
  id: string;
  cv: string;
  revision: number;
  template: string;
  exported: string;
};

export type ExportFormat = "docx" | "pdf";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["docx", "pdf"];

export function cvExportId(target: string): string {
  return `EXPORT-${targetSlug(target)}`;
}

/**
 * What the renderer reads: the draft as Markdown under a small front matter.
 * The renderer drops the HTML comments (the cited ids), so only the CV's own
 * words print. Career Tracker's renderer reads the same text the same way.
 */
export function renderInput(draft: CvDraft, options: { citations?: boolean; omitEmpty?: boolean } = {}): string {
  const markdown = draftToMarkdown(draft, { printed: true, omitEmpty: options.omitEmpty });
  const body = options.citations === false ? markdown.replace(/\s*<!--[^\n]*?-->/g, "") : markdown;
  return `---\nid: ${draft.id}\nrevision: ${draft.revision}\n---\n\n${withHeadline(draft, body)}\n`;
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
): string {
  const words = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  const name = draft.header[0]?.text ?? "";
  const parts = [name, job.company ?? "", job.title].map(words).filter(Boolean);
  return `${[...parts, "CV"].join("_")}.${format}`;
}
