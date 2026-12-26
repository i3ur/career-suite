import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cvsDir, readGaps, readJob, readJobs, v3 } from "@career/core";
import { currentFit, bankDir, checkSavedJob, defaultJobDeps, defaultModel, evaluationBank, GapError, MODELS, saveJobPosting, type JobDeps } from "@career/gap-checker";
import { addCitation, createDraft, loadDraft, removeCitation, rewriteSummary, saveDraft } from "./draft.ts";
import { exportedFile, pythonRenderer, type ExportDeps } from "./export.ts";
import { listApplications, versionDownload } from "./lifecycle.ts";
import { decideLearn, listLearn } from "./v3/learn.ts";
import { jobSummary, jobView } from "./fit.ts";
import type { JobsResponse, JobView, SetupsResponse } from "./view.ts";
import { loadSaved } from "./v3/draft.ts";
import { reviewSavedDraft, type CallBody } from "./v3/models.ts";
import { setupPreview, setups, wordingBatch, wordings } from "./v3/material.ts";
import { approvedRevision, approveRevision, exportSavedDraft, listHistory, markSent } from "./v3/history.ts";

/**
 * The CV app's JSON API, served by the home screen under /api/cv. It runs
 * Gap Checker in this process, so the Gap Checker service need not run.
 *
 *   GET  /api/cv/jobs                 → JobsResponse: saved jobs with their latest fit counts
 *   POST /api/cv/jobs   {posting, title?, company?} → {job, created}: job intake (text, URL or file path)
 *   GET  /api/cv/jobs/<id>            → JobView: the job and its fit view
 *   POST /api/cv/jobs/<id>/check {model?} → JobView after a new check (writes gaps/v3/ and fits/v3/)
 *   GET  /api/cv/jobs/<id>/draft      → DraftView: the job's CV draft with its checks
 *   POST /api/cv/jobs/<id>/draft {relocation?, replace?, skeleton?, model?, effort?} → DraftView: a new draft from the fit
 *   POST /api/cv/jobs/<id>/draft/summary {revision, model?, effort?} → DraftView after rewriting the Summary
 *   PUT  /api/cv/jobs/<id>/draft {revision, draft: DraftEdit} → DraftView after saving the edits
 *   POST /api/cv/jobs/<id>/claims/<citation> {revision} → DraftView after adding evidence to this draft on purpose (the user's say-so)
 *   DELETE /api/cv/jobs/<id>/claims/<citation> {revision} → DraftView after taking added evidence back
 *   POST /api/cv/jobs/<id>/review {model?, effort?} → DraftView after reviewing the saved draft
 *   GET  /api/cv/templates            → TemplatesResponse: the renderer's CV templates
 *   POST /api/cv/jobs/<id>/approve {revision, accept?: [at…], template?} → DraftView after approving
 *   POST /api/cv/jobs/<id>/export {template?, revision?} → DraftView after exporting DOCX and PDF
 *   GET  /api/cv/jobs/<id>/export/docx|pdf → the exported file, as a download
 *   POST /api/cv/jobs/<id>/sent {revision, application?} → DraftView after marking the export sent
 *   GET  /api/cv/jobs/<id>/versions   → {versions}: approved and sent revisions, earlier sent CVs included
 *   GET  /api/cv/jobs/<id>/versions/<n> → an approved revision with its evidence
 *   GET  /api/cv/jobs/<id>/versions/<n>/docx|pdf → a revision's file; ?legacy=1 for a CV sent before the current bank format
 *   GET  /api/cv/applications         → {applications: [folder…]}: applications/ folders a sent PDF can go to
 *   GET  /api/cv/setups               → SetupsResponse: generic CV Setups and their drafts
 *   POST /api/cv/setups {setup, token?, confirmed?} → a preview, or the saved Setup with the preview's token
 *   GET  /api/cv/wordings             → {wordings}: approved CV texts
 *   POST /api/cv/wordings {wordings, token?, confirmed?} → a preview, or the approved batch with the preview's token
 *
 * Every /jobs/<JOB-id>/… route under a draft also answers as /setups/<SETUP-id>/…, for a generic CV.
 * A draft and everything after it is kept in cvs/v3/.
 *
 * Learn from sent CVs:
 *   GET  /api/cv/learn                → LearnResponse: open wording proposals
 *   POST /api/cv/learn/<L-id>/accept | decline → LearnResponse after the decision (accept approves a Wording)
 */

export type CvDeps = JobDeps & ExportDeps;

export const defaultCvDeps: CvDeps = {
  ...defaultJobDeps,
  cvsDir: () => cvsDir(),
  readBank: () => v3.readBankV3(bankDir()),
  gapBank: bank => evaluationBank(bank),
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

function download(res: ServerResponse, file: { path: string; name: string }, format: keyof typeof MIME): void {
  res.writeHead(200, {
    "content-type": MIME[format],
    "content-length": statSync(file.path).size,
    "content-disposition": `attachment; filename="${file.name}"`,
    "cache-control": "no-store",
  });
  createReadStream(file.path).pipe(res);
}

export async function loadJobView(id: string, deps: CvDeps): Promise<JobView | undefined> {
  const job = readJob(id, deps.jobsDir());
  if (!job) return undefined;
  const bank = await deps.loadBank();
  const view = jobView(job, currentFit(id, deps, bank), readGaps(deps.gapsDir()), bank);
  const draft = loadSaved(id, deps);
  if (draft) view.draft = { revision: draft.revision, edited: draft.edited, fit: draft.fit };
  return view;
}

export function listSetups(deps: CvDeps): SetupsResponse {
  return {
    setups: setups(deps).map((s) => {
      const draft = loadSaved(s.id, deps);
      return {
        id: s.id,
        title: s.title,
        headline: s.headline,
        descriptor: s.descriptor,
        wordings: s.wordings.length,
        ...(draft && { draft: { revision: draft.revision, edited: draft.edited } }),
      };
    }),
  };
}

export function listJobs(deps: CvDeps): JobsResponse {
  const bank = deps.currentBank?.();
  const jobs = readJobs(deps.jobsDir())
    // Newest first.
    .sort((a, b) => b.saved.localeCompare(a.saved) || a.id.localeCompare(b.id))
    .map((job) => jobSummary(job, currentFit(job.id, deps, bank)));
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
    if (path === "/api/cv/setups" && req.method === "GET") {
      send(res, 200, listSetups(deps));
      return true;
    }
    if (path === "/api/cv/setups" && req.method === "POST") {
      const bank = deps.readBank();
      const body = await readJson(req);
      if (body.token !== undefined && body.confirmed !== true) throw new GapError("Confirm the exact Setup preview first.", 409);
      send(res, 200, setupPreview(body.setup, bank, deps, body.token));
      return true;
    }
    if (path === "/api/cv/wordings") {
      const bank = deps.readBank();
      if (req.method === "GET") send(res, 200, { wordings: wordings(deps) });
      else if (req.method === "POST") {
        const body = await readJson(req);
        if (body.token !== undefined && body.confirmed !== true) throw new GapError("Confirm the exact Wording preview first.", 409);
        send(res, 200, wordingBatch(body.wordings, bank, deps, body.token));
      } else send(res, 405, { error: "Use GET or POST." });
      return true;
    }
    const historyPath = path.match(/^\/api\/cv\/(?:jobs\/(JOB-[A-Z0-9-]+)|setups\/(SETUP-[A-Z0-9-]+))\/versions\/(\d+)$/);
    if (historyPath && req.method === "GET") {
      send(res, 200, approvedRevision((historyPath[1] ?? historyPath[2])!, Number(historyPath[3]), deps));
      return true;
    }
    const historyList = path.match(/^\/api\/cv\/(?:jobs\/(JOB-[A-Z0-9-]+)|setups\/(SETUP-[A-Z0-9-]+))\/versions$/);
    if (historyList && req.method === "GET") {
      send(res, 200, { versions: listHistory((historyList[1] ?? historyList[2])!, deps) });
      return true;
    }
    if (path === "/api/cv/learn" && req.method === "GET") {
      send(res, 200, listLearn(deps));
      return true;
    }
    const learnPath = path.match(/^\/api\/cv\/learn\/(L-[0-9a-f]{6})\/(accept|decline)$/);
    if (learnPath && req.method === "POST") {
      send(res, 200, decideLearn(learnPath[1]!, learnPath[2] as "accept" | "decline", deps));
      return true;
    }
    if (path === "/api/cv/applications" && req.method === "GET") {
      send(res, 200, { applications: listApplications(deps) });
      return true;
    }
    const versionPath = path.match(/^\/api\/cv\/(?:jobs\/(JOB-[A-Z0-9-]+)|setups\/(SETUP-[A-Z0-9-]+))\/versions\/(\d+)\/(docx|pdf)$/);
    if (versionPath && req.method === "GET") {
      const format = versionPath[4] as "docx" | "pdf";
      const legacy = new URL(req.url ?? "/", "http://localhost").searchParams.get("legacy") === "1";
      const file = versionDownload((versionPath[1] ?? versionPath[2])!, Number(versionPath[3]), format, deps, legacy);
      download(res, file, format);
      return true;
    }
    const lifecyclePath = path.match(/^\/api\/cv\/(?:jobs\/(JOB-[A-Z0-9-]+)|setups\/(SETUP-[A-Z0-9-]+))\/(approve|sent)$/);
    if (lifecyclePath && req.method === "POST") {
      const id = (lifecyclePath[1] ?? lifecyclePath[2])!;
      const body = await readJson(req);
      if (lifecyclePath[3] === "approve") await approveRevision(id, body as CallBody, deps);
      else markSent(id, body, deps);
      send(res, 200, loadDraft(id, deps));
      return true;
    }
    // A generic CV's draft, review and export answer under /setups/<SETUP-id>/ as a job's do under /jobs/<JOB-id>/.
    path = path.replace(/^\/api\/cv\/setups\/(SETUP-[A-Z0-9-]+)\/(draft|review|export|claims)/, "/api/cv/jobs/$1/$2");
    const draftPath = path.match(/^\/api\/cv\/jobs\/((?:JOB|SETUP)-[A-Z0-9-]+)\/draft$/);
    if (draftPath) {
      const id = draftPath[1]!;
      if (req.method === "GET") {
        const view = loadDraft(id, deps);
        if (view) send(res, 200, view);
        else send(res, 404, { error: `${id} has no draft yet.` });
      } else if (req.method === "POST") send(res, 201, await createDraft(id, await readJson(req), deps));
      else if (req.method === "PUT") send(res, 200, saveDraft(id, await readJson(req), deps));
      else send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const summaryPath = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)\/draft\/summary$/);
    if (summaryPath) {
      if (req.method === "POST") send(res, 200, await rewriteSummary(summaryPath[1]!, await readJson(req), deps));
      else send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const claimPath = path.match(/^\/api\/cv\/jobs\/((?:JOB|SETUP)-[A-Z0-9-]+)\/claims\/([A-Z][A-Z0-9-]*(?:\.[a-z][a-z0-9_-]*)*)$/);
    if (claimPath) {
      const [, id, claim] = claimPath as unknown as [string, string, string];
      if (req.method === "POST") send(res, 200, addCitation(id, claim, await readJson(req), deps));
      else if (req.method === "DELETE") send(res, 200, removeCitation(id, claim, await readJson(req), deps));
      else send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const reviewPath = path.match(/^\/api\/cv\/jobs\/((?:JOB|SETUP)-[A-Z0-9-]+)\/review$/);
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
    const exportPath = path.match(/^\/api\/cv\/jobs\/((?:JOB|SETUP)-[A-Z0-9-]+)\/export(?:\/(docx|pdf))?$/);
    if (exportPath) {
      const id = exportPath[1]!;
      const format = exportPath[2] as "docx" | "pdf" | undefined;
      if (!format && req.method === "POST") {
        await exportSavedDraft(id, await readJson(req), deps);
        send(res, 200, loadDraft(id, deps));
      } else if (format && req.method === "GET") {
        download(res, exportedFile(id, format, deps), format);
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
