import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { SUITE_ROOT, type ExportFormat } from "@career/core";
import type { ApplicationDeps } from "./application.ts";
import type { DraftDeps } from "./draft.ts";
import type { TemplatesResponse } from "./view.ts";
import { requireDraft } from "./v3/draft.ts";
import { exportedVersion } from "./v3/history.ts";

/**
 * The Python renderer in tools/cv-render, which turns an approved revision
 * into DOCX and PDF and checks both (layout, words, fonts). v3/history.ts runs
 * it and keeps the files with the revision.
 */

export type RenderRequest = { input: string; template: string; docx: string; pdf: string };

export interface Renderer {
  templates(): Promise<TemplatesResponse>;
  /** Writes both files or throws a RenderError with the renderer's reasons. */
  render(request: RenderRequest): Promise<void>;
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

/** The current revision's exported file, with the name it should get. */
export function exportedFile(target: string, format: ExportFormat, deps: DraftDeps): { path: string; name: string } {
  return exportedVersion(target, requireDraft(target, deps).revision, format, deps);
}
