import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  checkDraft,
  keptClaims,
  cvExportId,
  EXPORT_FORMATS,
  exportFileName,
  exportPath,
  readDraft,
  readExport,
  readVersion,
  renderInput,
  SUITE_ROOT,
  writeExport,
  type CvExport,
  type ExportFormat,
} from "@career/core";
import { GapError } from "@career/gap-checker";
import { draftSource, sourceClaims, type DraftDeps, type DraftSource } from "./draft.ts";
import { applicationFolder, applicationsRoot, copyToApplication, type ApplicationDeps } from "./application.ts";
import type { TemplatesResponse } from "./view.ts";

/**
 * Export (roadmap 1.6): a job's saved draft to DOCX and PDF through the Python
 * renderer in tools/cv-render, which is Career Tracker's renderer moved here
 * (same layout, same layout QA, same PDF word and font checks). The files go
 * to cvs/CV-<job>.docx and .pdf, replaced together or not at all. A job's CV
 * is also copied into its application folder (applications/<folder>/, see
 * application.ts) under the name it is sent with.
 *
 * Export needs the draft's current revision approved (roadmap 1.7), as
 * Career Tracker's render did, and refuses a draft whose own checks fail.
 */

export type RenderRequest = { input: string; template: string; docx: string; pdf: string };

export interface Renderer {
  templates(): Promise<TemplatesResponse>;
  /** Writes both files or throws a RenderError with the renderer's reasons. */
  render(request: RenderRequest): Promise<void>;
  /** A cover letter (roadmap 1.8), in the CV's look; one layout, no template. */
  renderLetter(request: Omit<RenderRequest, "template">): Promise<void>;
}

export class RenderError extends Error {}

export const CV_RENDER_DIR = join(SUITE_ROOT, "tools", "cv-render");

/** CV_RENDER_PYTHON, else tools/cv-render/.venv (made by `uv sync` there). */
export function renderPython(env: NodeJS.ProcessEnv = process.env): string {
  return env.CV_RENDER_PYTHON?.trim() || join(CV_RENDER_DIR, ".venv", "bin", "python");
}

const run = promisify(execFile);

/** The renderer as a command: `python -m cvrender …`, one JSON object out. */
export function pythonRenderer(python: string = renderPython()): Renderer {
  let templates: Promise<TemplatesResponse> | undefined;
  const call = async (args: string[], timeout: number): Promise<Record<string, unknown>> => {
    if (python.includes("/") && !existsSync(python))
      throw new RenderError(`The CV renderer isn't set up: run \`uv sync\` in tools/cv-render (no ${python}).`);
    let stdout: string;
    try {
      ({ stdout } = await run(python, ["-m", "cvrender", ...args], { cwd: CV_RENDER_DIR, timeout, maxBuffer: 1 << 20 }));
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string; killed?: boolean; message: string };
      if (err.killed) throw new RenderError("The CV renderer took too long.");
      const out = parseJson(err.stdout);
      const reasons = Array.isArray(out?.errors) ? (out.errors as string[]) : [err.stderr?.trim().split("\n").at(-1) || err.message];
      throw new RenderError(reasons.join(" "));
    }
    const out = parseJson(stdout);
    if (!out) throw new RenderError("The CV renderer gave no answer.");
    return out;
  };
  return {
    templates() {
      templates ??= call(["templates"], 30_000).then((o) => o as unknown as TemplatesResponse);
      // A failed call is tried again next time.
      templates.catch(() => (templates = undefined));
      return templates;
    },
    async render(r) {
      // soffice can take a while on its first start.
      await call(["render", r.input, "--template", r.template, "--docx", r.docx, "--pdf", r.pdf], 180_000);
    },
    async renderLetter(r) {
      await call(["letter", r.input, "--docx", r.docx, "--pdf", r.pdf], 180_000);
    },
  };
}

function parseJson(text: string | undefined): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse((text ?? "").trim().split("\n").at(-1) ?? "");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export type ExportDeps = DraftDeps & ApplicationDeps & { renderer: Renderer };

export async function exportSavedDraft(target: string, body: { template?: unknown; revision?: unknown }, deps: ExportDeps): Promise<CvExport> {
  const draft = readDraft(target, deps.cvsDir());
  if (!draft) throw new GapError("This CV has no draft yet.", 404);
  if (body.revision !== undefined && body.revision !== draft.revision)
    throw new GapError("The draft changed since this page loaded it. Reload to see it.", 409);
  if (!readVersion(draft.id, draft.revision, deps.cvsDir()))
    throw new GapError(`Approve revision ${draft.revision} first: export renders only an approved revision.`, 409);
  const source = draftSource(target, deps);
  const bank = deps.readBank();
  // The revision is approved: a Claim a later fit left out doesn't stop its export.
  const allowed = sourceClaims(source, bank, draft);
  const errors = checkDraft(draft, bank, allowed, keptClaims(draft, bank, allowed)).filter((i) => i.level === "error");
  if (errors.length) throw new GapError(`Fix the draft before exporting: ${errors.map((e) => e.message).join(" ")}`, 409);

  const { templates, default: fallback } = await deps.renderer.templates().catch((e: Error) => {
    throw new GapError(e.message, 500);
  });
  const template = body.template === undefined ? fallback : body.template;
  if (typeof template !== "string" || !templates.some((t) => t.id === template)) throw new GapError(`Unknown template ${String(template)}.`, 400);

  const dir = deps.cvsDir();
  const before = readExport(target, dir);
  // Render beside the final files, then move both in: a failed export leaves the last one whole.
  const work = mkdtempSync(join(dir, ".export-"));
  try {
    const input = join(work, `${draft.id}.md`);
    writeFileSync(input, renderInput(draft));
    const tmp = { docx: join(work, `${draft.id}.docx`), pdf: join(work, `${draft.id}.pdf`) };
    try {
      await deps.renderer.render({ input, template, ...tmp });
    } catch (e) {
      throw new GapError(`Export failed: ${(e as Error).message}`, e instanceof RenderError ? 422 : 500);
    }
    if (readDraft(target, dir)?.revision !== draft.revision) throw new GapError("The draft changed while it was exported. Export again.", 409);
    for (const f of EXPORT_FORMATS) renameSync(tmp[f], exportPath(draft, f, dir));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const record: CvExport = { id: cvExportId(target), cv: draft.id, revision: draft.revision, template, exported: deps.today() };
  // A job CV also goes into its application folder, under the name it is sent with.
  const folder = source.job && applicationFolder(source.job, deps);
  if (folder) {
    const lastSent = before && readVersion(draft.id, before.revision, dir)?.sent;
    const owned = before?.application === folder && !lastSent ? (before.copied ?? []) : [];
    const files = EXPORT_FORMATS.map((f) => ({ from: exportPath(draft, f, dir), name: exportFileName(draft, fileTitle(source), f) }));
    record.application = folder;
    record.copied = copyToApplication(files, join(applicationsRoot(deps), folder), owned, draft.revision);
  }
  writeExport(record, dir);
  return record;
}

/** What a downloaded file is named after: the job's company and title, or a generic CV's headline. */
export function fileTitle(source: DraftSource): { title: string; company?: string } {
  return source.setup ? { title: source.setup.headline || source.setup.title } : source.job;
}

/** The exported file to download, with the name it should get. */
export function exportedFile(target: string, format: ExportFormat, deps: DraftDeps): { path: string; name: string } {
  const draft = readDraft(target, deps.cvsDir());
  if (!draft || !readExport(target, deps.cvsDir())) throw new GapError("This CV hasn't been exported yet.", 404);
  const source = draftSource(target, deps);
  const path = exportPath(draft, format, deps.cvsDir());
  if (!existsSync(path)) throw new GapError(`No ${format.toUpperCase()} for this CV yet. Export it.`, 404);
  return { path, name: exportFileName(draft, fileTitle(source), format) };
}
