/**
 * The Applications dashboard: web/index.html and a JSON API over
 * tracker.json, on 127.0.0.1 only.
 *
 *   GET   /api/tracker                    classified rows plus `upcoming` and `today`
 *   GET   /api/backlog                    backlog rows in order, with fit, posting date and reasons;
 *                                         ?starred=1&location=&availability=&sort=default|fit|posted
 *   GET   /api/report                     outcome counts, row ids and rate; ?from=&to=&positioning=&family=
 *   GET   /api/rows/<id>/timeline         dated tracker facts and recorded edits
 *   GET   /api/rows/<id>/interview        JD, assigned CV, schedule, pack, Stories and Gaps; writes nothing
 *   GET   /api/rows/<id>/cvs              {cv_file, candidates}
 *   PATCH /api/rows/<id>/reminder       set, snooze or dismiss a local reminder
 *   PATCH /api/rows/<id>                  set fields the user owns (status, stage, cv_file ...)
 *   DELETE /api/rows/<id>                delete a draft: its job file moves to .deleted/
 *   POST  /api/rows/<id>/notes           append a dated note
 *   POST  /api/rescan                     scan, then the same answer as GET /api/tracker
 *   POST  /api/rows/<id>/check-availability   {result, row}; a closed posting marks an unsent row expired
 *   POST  /api/rows/<id>/prepare          interview prep pack (see prep.ts)
 *   GET   /files/<path>                   a file under applications/
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { backlogItems, selectBacklog, type AvailabilityChecks } from "./backlog.ts";
import { checkUrl, type Availability } from "./availability.ts";
import { dashboardRow, hasReply, reminderStage, todaySections } from "./classify.ts";
import { timeline } from "./timeline.ts";
import { appendEvent, newEvent, recordChanges, type Change } from "./history.ts";
import { readReminders, removeReminder, setReminder, validReminderDate } from "./reminders.ts";
import { interviewMaterials } from "./interview.ts";
import { PrepError, prepareRow } from "./prep.ts";
import { outcomeReport } from "./report.ts";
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
  type TrackerRow,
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
  if ("applied" in patch && typeof patch.applied !== "boolean") return "applied must be true or false";
  if ("applied_date" in patch && (typeof patch.applied_date !== "string" || (patch.applied_date && !ISO_DATE.test(patch.applied_date)))) {
    return "applied date must be YYYY-MM-DD or empty";
  }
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

/** Both drag-and-drop and single-field edits pass through here before any write. */
function reconcileMove(before: TrackerRow, row: TrackerRow, patch: Record<string, unknown>): string | undefined {
  const replied = hasReply(before);
  if (patch.stage === "no_response" && (replied || before.next_event || row.next_event || hasReply(row))) {
    return "A reply is already recorded. Keep the furthest stage while waiting for feedback.";
  }
  if (!("status" in patch || "applied" in patch || "stage" in patch)) return;

  // A stage-only edit can record a late reply. Editing a closed row's history keeps it closed.
  if (!("status" in patch)) {
    if (patch.applied === false) row.status = "draft";
    else if (patch.stage && !["withdrawn", "rejected"].includes(before.status)) {
      if (row.stage === "no_response") row.status = "submitted";
      else if (row.stage === "screen_reject") row.status = "rejected";
      else row.status = row.stage === "offer" ? "offer" : "interview";
    } else if (patch.applied && ["draft", "expired"].includes(before.status)) row.status = "submitted";
  }

  if (row.status === "expired" && before.applied) return "Only unsent applications can expire.";
  if (row.status === "draft" || row.status === "expired") {
    if (replied) return "Keep the recorded reply and close the application instead.";
    row.applied = false;
    row.stage = "";
    row.next_event = null;
    return;
  }
  row.applied = true;
  if (!before.applied && !row.applied_date && !("applied_date" in patch)) row.applied_date = today();

  if (row.status === "withdrawn" || row.status === "rejected") {
    if (before.stage && before.stage !== "no_response" && ("status" in patch || !row.stage)) row.stage = before.stage;
    if (row.status === "rejected" && (!row.stage || row.stage === "no_response") && !replied) row.stage = "screen_reject";
    row.next_event = null;
  } else if (row.status === "offer") {
    row.stage = "offer";
    row.next_event = null;
  } else if (row.status === "interview") {
    if (row.stage === "no_response" || row.stage === "screen_reject") row.stage = "";
  } else if (row.status === "submitted") {
    if (replied) return "Keep the furthest stage after a reply.";
    if (row.stage === "no_response") row.next_event = null;
  }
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

  // Only for this session: an old "open" says little, so it is not saved.
  const checks: AvailabilityChecks = new Map();

  const load = (): Tracker => {
    if (!existsSync(trackerPath(dir))) updateTracker(dir, { log });
    return readTracker(dir);
  };
  const dashboard = (tracker: Tracker) => {
    const day = today();
    const reminders = readReminders(dir);
    const rows = tracker.rows.map((row) => dashboardRow(row, day, reminders.get(row.id)));
    return { ...tracker, rows, sections: todaySections(rows, day), upcoming: upcomingEvents(rows, day), today: day };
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
      const filter = (name: string) => url.searchParams.get(name) || undefined;
      if (path === "/api/backlog") {
        const items = backlogItems({ applications: dir, bank: options.bank }, load().rows, checks, today());
        try {
          const filters = { starred: filter("starred") === "1", location: filter("location"), availability: filter("availability"), sort: filter("sort") };
          return sendJson(res, 200, { total: items.length, items: selectBacklog(items, filters) });
        } catch (error) {
          if (error instanceof TrackerError) return sendJson(res, 400, { error: error.message });
          throw error;
        }
      }
      if (path === "/api/report") {
        try {
          const filters = { from: filter("from"), to: filter("to"), positioning: filter("positioning"), family: filter("family") };
          return sendJson(res, 200, outcomeReport(load().rows, filters));
        } catch (error) {
          if (error instanceof TrackerError) return sendJson(res, 400, { error: error.message });
          throw error;
        }
      }
      const timelineId = rowIdOf(path, "/timeline");
      if (timelineId !== undefined) {
        const row = findRow(load(), timelineId);
        if (!row) return sendJson(res, 404, { error: "Unknown application" });
        return sendJson(res, 200, { entries: timeline(dir, row) });
      }
      const interviewId = rowIdOf(path, "/interview");
      if (interviewId !== undefined) {
        const row = findRow(load(), interviewId);
        if (!row) return sendJson(res, 404, { error: "Unknown application" });
        return sendJson(res, 200, interviewMaterials({ applications: dir, bank: options.bank }, row));
      }
      const cvsOf = rowIdOf(path, "/cvs");
      if (cvsOf !== undefined) {
        const row = findRow(load(), cvsOf);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        return sendJson(res, 200, { cv_file: row.cv_file || null, candidates: cvCandidates(dir, rowSlug(row)) });
      }
      if (path.startsWith("/files/")) {
        const target = resolve(dir, decodeURIComponent(path.slice("/files/".length)));
        const rel = relative(dir, target);
        if (rel.split(sep)[0] === ".timeline" || rel.startsWith("..") || isAbsolute(rel) || !existsSync(target) || !statSync(target).isFile()) {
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
      const reminderId = rowIdOf(path, "/reminder");
      if (reminderId !== undefined) {
        const { action, date } = await readJson(req);
        const row = findRow(load(), reminderId);
        if (!row) return sendJson(res, 404, { error: "Unknown application" });
        const day = today();
        const { reminder, classification } = dashboardRow(row, day, readReminders(dir).get(row.id));
        if (!reminder) return sendJson(res, 409, { error: "Follow-ups are unavailable for this application." });
        const stage = reminderStage(row);
        if (action === "done") {
          setReminder(dir, row.id, { stage, date: null });
        } else if (action === "set" || action === "snooze") {
          if (!validReminderDate(date)) return sendJson(res, 400, { error: "Choose a valid calendar date." });
          if (action === "snooze" && (date <= day || (reminder.date && date <= reminder.date))) {
            return sendJson(res, 400, { error: "Choose a date after today and the current reminder." });
          }
          if (classification.column === "scheduled" && row.next_event && date <= row.next_event.at) {
            return sendJson(res, 400, { error: "Choose a follow-up date after the interview." });
          }
          setReminder(dir, row.id, { stage, date });
        } else {
          return sendJson(res, 400, { error: "Unknown reminder action." });
        }
        recordChanges(dir, "dashboard", row, row, {
          field: "reminder", action, from: reminder.done ? "dismissed" : reminder.date ?? "",
          to: action === "done" ? "dismissed" : String(date),
        });
        return sendJson(res, 200, { ok: true });
      }

      const id = rowIdOf(path);
      if (id === undefined) return sendJson(res, 404, { error: "not found" });
      const patch = await readJson(req);
      const tracker = load();
      let row = findRow(tracker, id);
      if (!row) return sendJson(res, 404, { error: "unknown row" });
      const before = { ...row };
      const problem = validatePatch(patch);
      if (problem) return sendJson(res, 400, { error: problem });
      for (const key of PLAIN_FIELDS) if (key in patch) (row as Record<string, unknown>)[key] = patch[key];
      if ("stage_dates" in patch) {
        const dates = { ...row.stage_dates, ...(patch.stage_dates as Record<string, string>) };
        row.stage_dates = Object.fromEntries(Object.entries(dates).filter(([, value]) => value));
      }
      if ("next_event" in patch) row.next_event = patch.next_event as Tracker["rows"][number]["next_event"];
      const error = reconcileMove(before, row, patch);
      if (error) return sendJson(res, 400, { error });
      if ("cv_file" in patch) {
        try {
          assignCv(row, String(patch.cv_file ?? ""), dir);
        } catch (error) {
          if (error instanceof TrackerError) return sendJson(res, 400, { error: error.message });
          throw error;
        }
      }
      let cleared: Change | undefined;
      if (reminderStage(before) !== reminderStage(row) || !row.applied || ["withdrawn", "rejected"].includes(row.status)) {
        const previous = readReminders(dir).get(row.id);
        if (previous) cleared = { field: "reminder", action: "clear", from: previous.date ?? "dismissed", to: "" };
        removeReminder(dir, row.id);
      }
      writeTracker(dir, tracker);
      if ("cv_file" in patch) {
        // The scan turns cv_file into the File link and CV date.
        updateTracker(dir, { log });
        row = findRow(readTracker(dir), id) ?? row;
      }
      recordChanges(dir, "dashboard", before, row, cleared);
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
      const noteId = rowIdOf(path, "/notes");
      if (noteId !== undefined) {
        const { date = today(), note } = await readJson(req);
        const row = findRow(load(), noteId);
        if (!row) return sendJson(res, 404, { error: "Unknown application" });
        if (!validReminderDate(date)) return sendJson(res, 400, { error: "Choose a valid calendar date." });
        if (typeof note !== "string" || !note.trim()) return sendJson(res, 400, { error: "Enter a note." });
        const event = { ...newEvent(row.id, "dashboard"), date, note: note.trim() };
        appendEvent(dir, event);
        return sendJson(res, 201, { id: event.id });
      }
      const checkId = rowIdOf(path, "/check-availability");
      if (checkId !== undefined) {
        let tracker = load();
        let row = findRow(tracker, checkId);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        if (!row.link?.url) return sendJson(res, 400, { error: "row has no posting link" });
        const checkedUrl = row.link.url;
        const result = await check(checkedUrl);
        // The dashboard may have changed the row while the posting was being checked.
        tracker = load();
        row = findRow(tracker, checkId);
        if (!row) return sendJson(res, 404, { error: "unknown row" });
        // The result says nothing about a link that replaced the checked one.
        if (row.link?.url !== checkedUrl) return sendJson(res, 409, { error: "The posting link changed during the check. Check again." });
        checks.set(row.id, { url: checkedUrl, result, checked: today() });
        if (result === "closed" && ["draft", "submitted"].includes(row.status) && !row.applied) {
          const before = { ...row };
          row.status = "expired";
          row.cancel_reason = `Posting no longer available (checked ${today()})`;
          writeTracker(dir, tracker);
          recordChanges(dir, "dashboard", before, row);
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
