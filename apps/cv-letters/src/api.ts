import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cvsDir, lettersDir, motivationsDir, readDraft, readFit, readGaps, readJob, readJobs, readLetter, readSetups, v2 } from "@career/core";
import { bankDir, checkSavedJob, defaultJobDeps, defaultModel, GapError, MODELS, saveJobPosting, type JobDeps } from "@career/gap-checker";
import { addDraftClaim, createDraft, loadDraft, removeDraftClaim, rewriteSummary, saveDraft } from "./draft.ts";
import { exportedFile, exportSavedDraft, pythonRenderer, type ExportDeps } from "./export.ts";
import { approveDraft, listApplications, markSent, versionDownload, type SentDeps } from "./lifecycle.ts";
import {
  approveLetter,
  draftLetter,
  exportLetter,
  letterFile,
  letterVersionDownload,
  letterView,
  listMotivations,
  markLetterSent,
  reviewLetter,
  saveLetter,
  saveMotivation,
  type LetterDeps,
} from "./letter.ts";
import { reviewSavedDraft, type ReviewDeps } from "./review.ts";
import { decideLearn, listLearn } from "./learn.ts";
import { jobSummary, jobView } from "./fit.ts";
import type { JobsResponse, JobView, SetupsResponse } from "./view.ts";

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
 *   POST /api/cv/jobs/<id>/claims/<CLM-id> {revision?} → DraftView after adding a bank Claim to this draft on purpose (the user's say-so)
 *   DELETE /api/cv/jobs/<id>/claims/<CLM-id> {revision?} → DraftView after taking an added Claim back
 *   POST /api/cv/jobs/<id>/review {model?} → DraftView after reviewing the saved draft (writes cvs/REVIEW-<job>.md)
 *   GET  /api/cv/templates            → TemplatesResponse: the renderer's CV templates
 *   POST /api/cv/jobs/<id>/export {template?, revision?} → DraftView after exporting (writes cvs/CV-<job>.docx, .pdf, EXPORT-<job>.md)
 *   GET  /api/cv/jobs/<id>/export/docx|pdf → the exported file, as a download
 *   POST /api/cv/jobs/<id>/approve {revision, accept?: [at…]} → DraftView after approving (writes cvs/versions/CV-<job>-r<n>.md)
 *   POST /api/cv/jobs/<id>/sent {revision, application?} → DraftView after marking the export sent (copies its files beside the version)
 *   GET  /api/cv/jobs/<id>/versions/<n>/docx|pdf → a sent version's file, as a download
 *   GET  /api/cv/applications         → {applications: [folder…]}: applications/ folders a sent PDF can go to
 *   GET  /api/cv/setups               → SetupsResponse: generic CV setups (cvs/setups/) and their drafts
 *
 * Every /jobs/<JOB-id>/… route under a draft also answers as /setups/<SETUP-id>/…, for a generic CV (roadmap 1.7).
 *
 * Cover letters (roadmap 1.8), for a saved job:
 *   GET  /api/cv/motivations          → MotivationsResponse: every saved motivation, to reuse from
 *   GET  /api/cv/jobs/<id>/letter     → LetterView: the motivation, the letter and its checks
 *   PUT  /api/cv/jobs/<id>/motivation {text} → LetterView after saving the motivation (writes motivations/)
 *   POST /api/cv/jobs/<id>/letter {replace?, relocation?, model?} → LetterView: the agent drafts the letter (writes letters/)
 *   PUT  /api/cv/jobs/<id>/letter {revision, letter: LetterEdit} → LetterView after saving the edits
 *   POST /api/cv/jobs/<id>/letter/review | approve {revision, accept?} | export {revision} | sent {revision, application?} → LetterView
 *   GET  /api/cv/jobs/<id>/letter/export/docx|pdf, /letter/versions/<n>/docx|pdf → the file, as a download
 *
 * Learn from sent CVs (roadmap 1.9):
 *   GET  /api/cv/learn                → LearnResponse: open wording proposals
 *   POST /api/cv/learn/<L-id>/accept | decline → LearnResponse after the decision (accept writes the bank)
 */

export type CvDeps = JobDeps & ReviewDeps & ExportDeps & SentDeps & LetterDeps;

export const defaultCvDeps: CvDeps = {
  ...defaultJobDeps,
  cvsDir: () => cvsDir(),
  lettersDir: () => lettersDir(),
  motivationsDir: () => motivationsDir(),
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
  const view = jobView(job, readFit(id, deps.fitsDir()), readGaps(deps.gapsDir()), await deps.loadBank());
  const draft = readDraft(id, deps.cvsDir());
  if (draft) view.draft = { revision: draft.revision, edited: draft.edited, fit: draft.fit };
  const letter = readLetter(id, deps.lettersDir());
  if (letter) view.letter = { revision: letter.revision, edited: letter.edited };
  return view;
}

export function listSetups(deps: CvDeps): SetupsResponse {
  const setups = readSetups(deps.cvsDir()).map((s) => {
    const draft = readDraft(s.id, deps.cvsDir());
    return {
      id: s.id,
      title: s.title,
      headline: s.headline,
      descriptor: s.descriptor,
      default: s.default,
      claims: s.claims.length,
      ...(draft ? { draft: { revision: draft.revision, edited: draft.edited } } : {}),
    };
  });
  return { setups };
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
    if (path === "/api/cv/setups" && req.method === "GET") {
      send(res, 200, listSetups(deps));
      return true;
    }
    if (path === "/api/cv/motivations" && req.method === "GET") {
      send(res, 200, listMotivations(deps));
      return true;
    }
    if (await handleLetterApi(req, res, path, deps)) return true;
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
      const file = versionDownload((versionPath[1] ?? versionPath[2])!, Number(versionPath[3]), format, deps);
      download(res, file, format);
      return true;
    }
    const lifecyclePath = path.match(/^\/api\/cv\/(?:jobs\/(JOB-[A-Z0-9-]+)|setups\/(SETUP-[A-Z0-9-]+))\/(approve|sent)$/);
    if (lifecyclePath && req.method === "POST") {
      const id = (lifecyclePath[1] ?? lifecyclePath[2])!;
      const body = await readJson(req);
      if (lifecyclePath[3] === "approve") approveDraft(id, body, deps);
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
    const claimPath = path.match(/^\/api\/cv\/jobs\/((?:JOB|SETUP)-[A-Z0-9-]+)\/claims\/(CLM-[A-Z0-9-]+)$/);
    if (claimPath) {
      const [, id, claim] = claimPath as unknown as [string, string, string];
      if (req.method === "POST") send(res, 200, addDraftClaim(id, claim, await readJson(req), deps));
      else if (req.method === "DELETE") send(res, 200, removeDraftClaim(id, claim, await readJson(req), deps));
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

/** The letter routes under /api/cv/jobs/<id>/letter and /motivation (roadmap 1.8). */
async function handleLetterApi(req: IncomingMessage, res: ServerResponse, path: string, deps: CvDeps): Promise<boolean> {
  const m = path.match(/^\/api\/cv\/jobs\/(JOB-[A-Z0-9-]+)\/(motivation|letter)(?:\/(review|approve|export|sent)|\/export\/(docx|pdf)|\/versions\/(\d+)\/(docx|pdf))?$/);
  if (!m) return false;
  const id = m[1]!;
  const [, , what, step, exportFormat, version, versionFormat] = m;
  if (what === "motivation") {
    if (req.method !== "PUT" || step || exportFormat || version) send(res, 405, { error: `${req.method} is not allowed here.` });
    else {
      saveMotivation(id, await readJson(req), deps);
      send(res, 200, letterView(id, deps));
    }
    return true;
  }
  if (exportFormat || version) {
    if (req.method !== "GET") send(res, 405, { error: `${req.method} is not allowed here.` });
    else if (exportFormat) download(res, letterFile(id, exportFormat as "docx" | "pdf", deps), exportFormat as "docx" | "pdf");
    else download(res, letterVersionDownload(id, Number(version), versionFormat as "docx" | "pdf", deps), versionFormat as "docx" | "pdf");
    return true;
  }
  if (step) {
    if (req.method !== "POST") {
      send(res, 405, { error: `${req.method} is not allowed here.` });
      return true;
    }
    const body = await readJson(req);
    if (step === "review") await reviewLetter(id, body, deps);
    else if (step === "approve") approveLetter(id, body, deps);
    else if (step === "export") await exportLetter(id, body, deps);
    else markLetterSent(id, body, deps);
    send(res, 200, letterView(id, deps));
    return true;
  }
  if (req.method === "GET") send(res, 200, letterView(id, deps));
  else if (req.method === "POST") send(res, 201, await draftLetter(id, await readJson(req), deps));
  else if (req.method === "PUT") send(res, 200, saveLetter(id, await readJson(req), deps));
  else send(res, 405, { error: `${req.method} is not allowed here.` });
  return true;
}
