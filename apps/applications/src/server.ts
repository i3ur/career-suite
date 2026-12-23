/**
 * The Applications dashboard: web/index.html and a JSON API over
 * tracker.json, on 127.0.0.1 only.
 *
 *   GET   /api/tracker                    classified rows plus `upcoming` and `today`
 *   GET   /api/rows/<id>/cvs              {cv_file, candidates}
 *   PATCH /api/rows/<id>                  set fields the user owns (status, stage, cv_file ...)
 *   DELETE /api/rows/<id>                delete a draft: its job file moves to .deleted/
 *   POST  /api/rescan                     scan, then the same answer as GET /api/tracker
 *   POST  /api/rows/<id>/check-availability   {result, row}; a closed posting marks an unsent row expired
 *   POST  /api/rows/<id>/prepare          interview prep pack (see prep.ts)
 *   GET   /files/<path>                   a file under applications/
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { checkUrl, type Availability } from "./availability.ts";
import { classifyApplication } from "./classify.ts";
import { PrepError, prepareRow } from "./prep.ts";
import { deleteDraft, updateTracker, type Log } from "./scan.ts";
import {
  ISO_DATE,
  STAGES,
  STATUSES,
  TrackerError,
  assignCv,
  cvCandidates,
  findRow,
  readTracker,
  rowSlug,
  trackerPath,
  today,
  upcomingEvents,
  writeTracker,
  type Tracker,
} from "./tracker.ts";

export const DEFAULT_PORT = 8765;
const PAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "index.html");
/** Fields the dashboard may set as they come. */
const PLAIN_FIELDS = [
  "applied",
  "applied_date",
  "favorite",
  "status",
  "salary_range",
  "comments",
  "location",
  "cancel_reason",
  "compensation_notes",
  "stage",
] as const;

export interface ServerOptions {
  /** applications/ in the data folder. */
  applications: string;
  /** The Evidence Bank, for interview prep. */
  bank: string;
  log?: Log;
  checkUrl?: (url: string) => Promise<Availability>;
}

export function validatePatch(patch: Record<string, unknown>): string | undefined {
  if ("status" in patch && !(STATUSES as readonly unknown[]).includes(patch.status)) return `unknown status: ${JSON.stringify(patch.status)}`;
  if ("next_event" in patch && patch.next_event !== null) {
    const event = patch.next_event as { at?: unknown } | undefined;
    if (typeof event !== "object" || !event || typeof event.at !== "string" || !ISO_DATE.test(event.at)) {
      return "next_event must be null or an object with at: YYYY-MM-DD";
    }
  }
  if ("stage" in patch && !["", ...STAGES].includes(patch.stage as string)) return `unknown stage: ${JSON.stringify(patch.stage)}`;
  if ("stage_dates" in patch) {
    const dates = patch.stage_dates;
    if (typeof dates !== "object" || dates === null || Array.isArray(dates)) return "stage_dates must be an object";
    for (const [stage, value] of Object.entries(dates)) {
      if (!(STAGES as readonly string[]).includes(stage)) return `unknown stage in stage_dates: ${JSON.stringify(stage)}`;
      if (value && !(typeof value === "string" && ISO_DATE.test(value))) return `stage date must be YYYY-MM-DD: ${JSON.stringify(value)}`;
    }
  }
  return undefined;
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(body), "cache-control": "no-store" });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  send(res, status, JSON.stringify(body), "application/json; charset=utf-8");
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8").trim();
  const value = JSON.parse(text || "{}") as unknown;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SyntaxError("body must be a JSON object");
  return value as Record<string, unknown>;
}

/** `/api/rows/<id><suffix>` → the decoded id. */
function rowIdOf(path: string, suffix = ""): string | undefined {
  const prefix = "/api/rows/";
  if (!path.startsWith(prefix) || !path.endsWith(suffix) || path.length <= prefix.length + suffix.length) return undefined;
  const raw = path.slice(prefix.length, path.length - suffix.length);
  if (!suffix && raw.includes("/")) return undefined;
  return decodeURIComponent(raw);
}

export function createTrackerServer(options: ServerOptions): Server {
  const dir = resolve(options.applications);
  const log = options.log ?? ((line: string) => console.error(line));
  const check = options.checkUrl ?? checkUrl;

  const load = (): Tracker => {
    if (!existsSync(trackerPath(dir))) updateTracker(dir, { log });
    return readTracker(dir);
  };
  const dashboard = (tracker: Tracker) => {
    const day = today();
    const rows = tracker.rows.map((row) => ({ ...row, classification: classifyApplication(row, day) }));
    return { ...tracker, rows, upcoming: upcomingEvents(rows, day), today: day };
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method ?? "GET";

    // Writes come only from the dashboard page itself.
    if (method !== "GET" && req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
      return sendJson(res, 403, { error: "requests must come from the dashboard" });
    }

    if (method === "GET") {
      if (path === "/" || path === "/index.html") return send(res, 200, readFileSync(PAGE), "text/html; charset=utf-8");
      if (path === "/api/tracker") return sendJson(res, 200, dashboard(load()));
      const cvsOf = rowIdOf(path, "/cvs");
      if (cvsOf !== undefined) {
        const row = findRow(load(), cvsOf);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        return sendJson(res, 200, { cv_file: row.cv_file || null, candidates: cvCandidates(dir, rowSlug(row)) });
      }
      if (path.startsWith("/files/")) {
        const target = resolve(dir, decodeURIComponent(path.slice("/files/".length)));
        const rel = relative(dir, target);
        if (rel.startsWith("..") || isAbsolute(rel) || !existsSync(target) || !statSync(target).isFile()) {
          return sendJson(res, 404, { error: "not found" });
        }
        const realRel = relative(realpathSync(dir), realpathSync(target));
        if (realRel.startsWith(`..${sep}`) || realRel === ".." || isAbsolute(realRel)) return sendJson(res, 404, { error: "not found" });
        const type = extname(target).toLowerCase() === ".md" ? "text/markdown; charset=utf-8" : "application/octet-stream";
        return send(res, 200, readFileSync(target), type);
      }
      return sendJson(res, 404, { error: "not found" });
    }

    if (method === "PATCH") {
      const id = rowIdOf(path);
      if (id === undefined) return sendJson(res, 404, { error: "not found" });
      const tracker = load();
      let row = findRow(tracker, id);
      if (!row) return sendJson(res, 404, { error: "unknown row" });
      const patch = await readJson(req);
      const problem = validatePatch(patch);
      if (problem) return sendJson(res, 400, { error: problem });
      for (const key of PLAIN_FIELDS) if (key in patch) (row as Record<string, unknown>)[key] = patch[key];
      if ("stage_dates" in patch) {
        row.stage_dates = Object.fromEntries(Object.entries(patch.stage_dates as Record<string, string>).filter(([, v]) => v));
      }
      if ("next_event" in patch) row.next_event = patch.next_event as Tracker["rows"][number]["next_event"];
      if ("cv_file" in patch) {
        try {
          assignCv(row, String(patch.cv_file ?? ""), dir);
        } catch (error) {
          if (error instanceof TrackerError) return sendJson(res, 400, { error: error.message });
          throw error;
        }
      }
      if (row.applied && !row.applied_date) row.applied_date = today();
      writeTracker(dir, tracker);
      if ("cv_file" in patch) {
        // The scan turns cv_file into the File link and CV date.
        updateTracker(dir, { log });
        row = findRow(readTracker(dir), id) ?? row;
      }
      return sendJson(res, 200, row);
    }

    if (method === "DELETE") {
      const id = rowIdOf(path);
      if (id === undefined) return sendJson(res, 404, { error: "not found" });
      if (!findRow(load(), id)) return sendJson(res, 404, { error: "unknown row" });
      try {
        return sendJson(res, 200, { moved: deleteDraft(dir, id, { log }) });
      } catch (error) {
        if (error instanceof TrackerError) return sendJson(res, 409, { error: error.message });
        throw error;
      }
    }

    if (method === "POST") {
      if (path === "/api/rescan") {
        updateTracker(dir, { log });
        return sendJson(res, 200, dashboard(readTracker(dir)));
      }
      const checkId = rowIdOf(path, "/check-availability");
      if (checkId !== undefined) {
        const tracker = load();
        const row = findRow(tracker, checkId);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        if (!row.link?.url) return sendJson(res, 400, { error: "row has no posting link" });
        const result = await check(row.link.url);
        if (result === "closed" && ["draft", "submitted"].includes(row.status) && !row.applied) {
          row.status = "expired";
          row.cancel_reason = `Posting no longer available (checked ${today()})`;
          writeTracker(dir, tracker);
        }
        return sendJson(res, 200, { result, row });
      }
      const prepId = rowIdOf(path, "/prepare");
      if (prepId !== undefined) {
        const row = findRow(load(), prepId);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        try {
          return sendJson(res, 200, prepareRow({ applications: dir, bank: options.bank }, row));
        } catch (error) {
          if (error instanceof PrepError) return sendJson(res, error.code === 1 ? 400 : 500, { error: error.message });
          throw error;
        }
      }
    }
    return sendJson(res, 404, { error: "not found" });
  }

  return createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      const status = error instanceof SyntaxError || error instanceof URIError ? 400 : 500;
      if (!res.headersSent) sendJson(res, status, { error: (error as Error).message });
      else res.end();
    });
  });
}
