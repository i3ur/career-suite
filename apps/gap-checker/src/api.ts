import { createHash } from "node:crypto";
import { resolveBankDir, v3 } from "@career/core";
import type { IncomingMessage, ServerResponse } from "node:http";
import { requestReport, ServiceError, type GapResponse } from "./gap-service.ts";

/**
 * The Gap Checker page's JSON API, served by the home screen under /api/gap.
 * It passes each request on to the Gap Checker service (services/gap-checker),
 * which does the work.
 *
 *   POST /api/gap/report {posting, model?} → GapResponse; on an error {error, …the service's body}
 */
export interface GapDeps {
  report: (posting: string, model?: string) => Promise<GapResponse>;
}

export const defaultGapDeps: GapDeps = { report: requestReport };

const MAX_BODY_BYTES = 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return undefined;
  }
}

/** Answers a request under /api/gap/; returns false for any other path. */
export async function handleGapApi(req: IncomingMessage, res: ServerResponse, path: string, deps: GapDeps = defaultGapDeps): Promise<boolean> {
  if (!path.startsWith("/api/gap/")) return false;
  if (path !== "/api/gap/report" || req.method !== "POST") {
    send(res, 404, { error: `no such endpoint: ${req.method} ${path}` });
    return true;
  }
  const body = await readJson(req);
  if (!body) {
    send(res, 400, { error: "Request body must be JSON, at most 1 MB." });
    return true;
  }
  if (typeof body.posting !== "string" || body.posting.trim() === "") {
    send(res, 400, { error: "Paste a job posting, its URL or a file path." });
    return true;
  }
  if (body.model !== undefined && typeof body.model !== "string") {
    send(res, 400, { error: "Model must be a model ID." });
    return true;
  }
  try {
    if (deps === defaultGapDeps) {
      const dir = resolveBankDir();
      const generation = createHash("sha256").update(JSON.stringify([dir, v3.fingerprint(dir)])).digest("hex");
      send(res, 200, await requestReport(body.posting, body.model, { generation, review: body.review === true, selection: body.selection }));
    } else send(res, 200, await deps.report(body.posting, body.model));
  } catch (error) {
    if (error instanceof ServiceError) {
      // The service's own error body (with `fetched` on a 422) goes to the page as is.
      const extra = typeof error.body === "object" && error.body !== null ? error.body : {};
      send(res, error.status, { ...extra, error: error.message });
    } else {
      send(res, 500, { error: error instanceof Error ? error.message : "Report failed." });
    }
  }
  return true;
}
