import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cvsDir, readDraft, readFit, readGaps, readJob, readJobs, v2 } from "@career/core";
import { bankDir, checkSavedJob, defaultJobDeps, defaultModel, GapError, MODELS, saveJobPosting, type JobDeps } from "@career/gap-checker";
import { createDraft, loadDraft, saveDraft } from "./draft.ts";
import { exportedFile, exportSavedDraft, pythonRenderer, type ExportDeps } from "./export.ts";
import { reviewSavedDraft, type ReviewDeps } from "./review.ts";
import { jobSummary, jobView } from "./fit.ts";
import type { JobsResponse, JobView } from "./view.ts";

/**
 * The CV app's JSON API, served by the home screen under /api/cv. It runs
 * Gap Checker in this process, so the Gap Checker service need not run.
 *
 *   GET  /api/cv/jobs                 → JobsResponse: saved jobs with their latest fit counts
 *   POST /api/cv/jobs   {posting, title?, company?} → {job, created}: job intake (text, URL or file path)
 *   GET  /api/cv/jobs/<id>            → JobView: the job and its fit view
 *   POST /api/cv/jobs/<id>/check {model?} → JobView after a new check (writes gaps/ and fits/)
 *   GET  /api/cv/jobs/<id>/draft      → DraftView: the job's CV draft with its checks
 *   POST /api/cv/jobs/<id>/draft {relocation?, replace?} → DraftView: a new draft from the fit (writes cvs/)
 *   PUT  /api/cv/jobs/<id>/draft {revision, draft: DraftEdit} → DraftView after saving the edits
 *   POST /api/cv/jobs/<id>/review {model?} → DraftView after reviewing the saved draft (writes cvs/REVIEW-<job>.md)
 *   GET  /api/cv/templates            → TemplatesResponse: the renderer's CV templates
 *   POST /api/cv/jobs/<id>/export {template?, revision?} → DraftView after exporting (writes cvs/CV-<job>.docx, .pdf, EXPORT-<job>.md)
 *   GET  /api/cv/jobs/<id>/export/docx|pdf → the exported file, as a download
 */

export type CvDeps = JobDeps & ReviewDeps & ExportDeps;

export const defaultCvDeps: CvDeps = {
  ...defaultJobDeps,
  cvsDir: () => cvsDir(),
  readBank: () => v2.readBankV2(bankDir()),
  renderer: pythonRenderer(),
};

const MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
} as const;

const MAX_BODY_BYTES = 200_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new GapError("Request is too large.", 400);
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    throw new GapError("Request body is not JSON.", 400);
  }
}

export async function loadJobView(id: string, deps: CvDeps): Promise<JobView | undefined> {
  const job = readJob(id, deps.jobsDir());
  if (!job) return undefined;
  const view = jobView(job, readFit(id, deps.fitsDir()), readGaps(deps.gapsDir()), await deps.loadBank());
  const draft = readDraft(id, deps.cvsDir());
  if (draft) view.draft = { revision: draft.revision, edited: draft.edited, fit: draft.fit };
  return view;
}

export function listJobs(deps: CvDeps): JobsResponse {
  const jobs = readJobs(deps.jobsDir())
    // Newest first.
    .sort((a, b) => b.saved.localeCompare(a.saved) || a.id.localeCompare(b.id))
    .map((job) => jobSummary(job, readFit(job.id, deps.fitsDir())));
  return { jobs, models: MODELS, defaultModel: defaultModel() };
}

/**
 * Answers a request under /api/cv; false when the path is not the CV app's.
 * The caller checks that a POST comes from the page itself.
 */
export async function handleCvApi(req: IncomingMessage, res: ServerResponse, path: string, deps: CvDeps = defaultCvDeps): Promise<boolean> {
  if (!path.startsWith("/api/cv/")) return false;
  try {
    if (path === "/api/cv/jobs" && req.method === "GET") {
      send(res, 200, listJobs(deps));
      return true;
    }
    if (path === "/api/cv/jobs" && req.method === "POST") {
      const body = await readJson(req);
      const saved = await saveJobPosting({ posting: body.posting, title: body.title, company: body.company }, deps);
      send(res, saved.created ? 201 : 200, saved);
      return true;
    }
    const draftPath = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)\/draft$/);
    if (draftPath) {
      const id = draftPath[1]!;
      if (req.method === "GET") {
        const view = loadDraft(id, deps);
        if (view) send(res, 200, view);
        else send(res, 404, { error: `${id} has no draft yet.` });
      } else if (req.method === "POST") send(res, 201, createDraft(id, await readJson(req), deps));
      else if (req.method === "PUT") send(res, 200, saveDraft(id, await readJson(req), deps));
      else send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const reviewPath = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)\/review$/);
    if (reviewPath && req.method === "POST") {
      const id = reviewPath[1]!;
      await reviewSavedDraft(id, await readJson(req), deps);
      send(res, 200, loadDraft(id, deps));
      return true;
    }
    if (path === "/api/cv/templates" && req.method === "GET") {
      send(res, 200, await deps.renderer.templates().catch((e: Error) => Promise.reject(new GapError(e.message, 500))));
      return true;
    }
    const exportPath = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)\/export(?:\/(docx|pdf))?$/);
    if (exportPath) {
      const id = exportPath[1]!;
      const format = exportPath[2] as "docx" | "pdf" | undefined;
      if (!format && req.method === "POST") {
        await exportSavedDraft(id, await readJson(req), deps);
        send(res, 200, loadDraft(id, deps));
      } else if (format && req.method === "GET") {
        const file = exportedFile(id, format, deps);
        res.writeHead(200, {
          "content-type": MIME[format],
          "content-length": statSync(file.path).size,
          "content-disposition": `attachment; filename="${file.name}"`,
          "cache-control": "no-store",
        });
        createReadStream(file.path).pipe(res);
      } else send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const match = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)(\/check)?$/);
    if (match && req.method === (match[2] ? "POST" : "GET")) {
      const id = match[1]!;
      if (match[2]) {
        const body = await readJson(req);
        await checkSavedJob({ job: id, model: body.model }, deps);
      }
      const view = await loadJobView(id, deps);
      if (view) send(res, 200, view);
      else send(res, 404, { error: `No saved job ${id}.` });
      return true;
    }
    send(res, 404, { error: `No route ${req.method} ${path}` });
  } catch (e) {
    if (e instanceof GapError) send(res, e.status, { error: e.message });
    else {
      console.error(e);
      send(res, 500, { error: e instanceof Error ? e.message : "Request failed." });
    }
  }
  return true;
}
