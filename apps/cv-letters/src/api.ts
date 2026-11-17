import type { IncomingMessage, ServerResponse } from "node:http";
import { readFit, readGaps, readJob, readJobs } from "@career/core";
import { checkSavedJob, defaultJobDeps, defaultModel, GapError, MODELS, saveJobPosting, type JobDeps } from "@career/gap-checker";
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
 */

export type CvDeps = JobDeps & { fitsDir: () => string };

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
  return jobView(job, readFit(id, deps.fitsDir()), readGaps(deps.gapsDir()), await deps.loadBank());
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
export async function handleCvApi(req: IncomingMessage, res: ServerResponse, path: string, deps: CvDeps = defaultJobDeps): Promise<boolean> {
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
