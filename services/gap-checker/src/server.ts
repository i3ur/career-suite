import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolveBankDir, v3 } from "@career/core";
import { digest, loadGapBank, renderBank, type GapBank } from "./bank.ts";
import { MODELS } from "./models.ts";
import { mode } from "./report.ts";
import { reviewSavedJob, checkSavedJob, defaultJobDeps, listGaps, listJobs, saveJobPosting, type JobDeps } from "./jobs.ts";
import { reviewGap, checkGaps, defaultDeps, GapError, type GapDeps } from "./service.ts";

/**
 * The service over HTTP, for Gap Checker's page and its eval. Local only: it
 * listens on 127.0.0.1 and reads your bank.
 *
 *   POST /report  {posting, model?}  → GapResponse, or {error, fetched?} with 400/422/500
 *   POST /report  {job, model?}      → GapResponse & {job, gaps}: checks a saved job and writes its gaps (404: no such job)
 *   POST /jobs    {posting, title?, company?} → {job, created}: saves a posting (text, URL or file) into jobs/
 *   GET  /jobs                       → saved jobs, without their text
 *   GET  /gaps                       → the gap list
 *   GET  /bank                       → {claims, roles, rendered}: the bank as the model reads it (the eval's judge needs it)
 *   GET  /health                     → {ok, mode, models}
 */

export const DEFAULT_PORT = 4310;
const MAX_BODY_BYTES = 200_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new GapError("Request is too large.", 400);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new GapError("Request body is not JSON.", 400);
  }
}

export function createGapServer(deps: GapDeps | JobDeps = defaultDeps): Server {
  // Fake GapDeps in tests keep their fakes; the data folder comes from the defaults.
  const jobDeps: JobDeps = "jobsDir" in deps ? deps : { ...defaultJobDeps, ...deps };
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    try {
      if (req.headers["x-bank-generation"]) {
        const dir = resolveBankDir();
        if (req.headers["x-bank-generation"] !== digest([dir, v3.fingerprint(dir)]))
          throw new GapError("Gap service selected a different bank. Restart it with the same data root.", 409);
      }
      if (req.method === "GET" && path === "/health") {
        return send(res, 200, { ok: true, mode: mode(), models: MODELS });
      }
      if (req.method === "GET" && path === "/bank") {
        const bank: GapBank = await deps.loadBank();
        return send(res, 200, { claims: bank.claims, roles: bank.roles, facts: bank.facts?.map(({ label }) => ({ label })), rendered: renderBank(bank) });
      }
      if (req.method === "POST" && path === "/report") {
        const body = (await readJson(req)) as Record<string, unknown> | null;
        if (body?.review === true && typeof body.job === "string")
          return send(res, 200, await reviewSavedJob(body.job, body.model, jobDeps));
        if (body?.review === true) return send(res, 200, await reviewGap({ posting: body.posting, model: body.model }, deps));
        if (body?.job !== undefined) return send(res, 200, await checkSavedJob({ job: body.job, model: body.model, selection: body.selection as v3.Selection }, jobDeps));
        return send(res, 200, await checkGaps({ posting: body?.posting, model: body?.model, selection: body?.selection as v3.Selection }, deps));
      }
      if (req.method === "POST" && path === "/jobs") {
        const body = (await readJson(req)) as Record<string, unknown> | null;
        const saved = await saveJobPosting({ posting: body?.posting, title: body?.title, company: body?.company }, jobDeps);
        return send(res, saved.created ? 201 : 200, saved);
      }
      if (req.method === "GET" && path === "/jobs") return send(res, 200, { jobs: listJobs(jobDeps) });
      if (req.method === "GET" && path === "/gaps") return send(res, 200, { gaps: listGaps(jobDeps) });
      return send(res, 404, { error: `No route ${req.method} ${path}` });
    } catch (e) {
      if (e instanceof GapError) return send(res, e.status, { error: e.message, fetched: e.fetched });
      console.error(e);
      return send(res, 500, { error: e instanceof Error ? e.message : "Request failed." });
    }
  });
}

export function startGapServer(port = Number(process.env.GAP_SERVICE_PORT ?? DEFAULT_PORT)): Server {
  // Fail at start, not on the first request, when the bank can't be read.
  const bank = loadGapBank();
  const server = createGapServer();
  // Reports take up to a few minutes.
  server.requestTimeout = 10 * 60 * 1000;
  server.listen(port, "127.0.0.1", () => {
    console.log(`Gap Checker service on http://127.0.0.1:${port} (mode ${mode()}, ${bank.claims.length} claims)`);
  });
  return server;
}
