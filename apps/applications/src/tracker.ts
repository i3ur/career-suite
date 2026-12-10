/**
 * applications/tracker.json: one row per job file, the furthest stage, and
 * the CV the user said was sent. tracker.json is the source; tracker.md is an
 * export the scan writes.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { resolveDataRoot } from "@career/core";

export const TRACKER_JSON = "tracker.json";
export const TRACKER_MD = "tracker.md";
/** 2: a row's CV is only its `cv_file`; the scan never guesses it. */
export const TRACKER_VERSION = 2;

export const STATUSES = ["draft", "submitted", "interview", "offer", "rejected", "withdrawn", "expired"] as const;
export const STICKY_STATUSES = new Set(["rejected", "interview", "offer", "withdrawn", "expired"]);
/** Furthest stage reached, in order. `assessment` is a test task before any conversation. */
export const STAGES = [
  "no_response",
  "screen_reject",
  "assessment",
  "recruiter_call",
  "technical_interview",
  "final_round",
  "offer",
] as const;
export type Stage = (typeof STAGES)[number];

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CV_SUFFIXES = new Set([".pdf", ".docx"]);
/** Statuses where no CV went out: still a draft, or the posting closed first. */
const NO_CV_STATUSES = new Set(["draft", "expired"]);

export interface Link {
  label: string;
  url: string;
}

export interface FileLink {
  kind: string;
  /** URL-encoded path under applications/. */
  path: string;
  label: string;
}

export interface NextEvent {
  at: string;
  kind?: string;
}

export interface TrackerRow {
  id: string;
  company_slug: string;
  company: string;
  role: string;
  link: Link | null;
  salary_range: string;
  applied: boolean;
  applied_date: string;
  cv_date: string;
  status: string;
  file: FileLink | null;
  comments: string;
  location: string;
  cancel_reason: string;
  compensation_notes: string;
  next_event: NextEvent | null;
  stage: string;
  stage_dates: Record<string, string>;
  cv_revision: string;
  positioning: string;
  claim_ids: string[];
  archetype?: string;
  precedent?: string;
  fit_score?: number;
  rubric_score?: number;
  cv_file?: string;
  favorite?: boolean;
  /** Kept because its job file is missing; written back unchanged. */
  missing_source?: boolean;
  [key: string]: unknown;
}

export interface Tracker {
  version: number;
  generated_at: string;
  rows: TrackerRow[];
}

export class TrackerError extends Error {}

/** applications/ in the data folder. */
export function applicationsDir(): string {
  return join(resolveDataRoot(), "applications");
}

/** Today as YYYY-MM-DD in local time. */
export function today(now: Date = new Date()): string {
  return localDate(now);
}

export function localDate(when: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
}

export function trackerPath(dir: string): string {
  return join(dir, TRACKER_JSON);
}

export function readTracker(dir: string): Tracker {
  const path = trackerPath(dir);
  if (!existsSync(path)) throw new TrackerError(`tracker.json missing: ${path} (run npm run applications:scan)`);
  const payload = JSON.parse(readFileSync(path, "utf8")) as Partial<Tracker>;
  return { version: payload.version ?? 1, generated_at: payload.generated_at ?? "", rows: payload.rows ?? [] };
}

export function writeTracker(dir: string, tracker: Tracker): void {
  writeFileSync(trackerPath(dir), `${JSON.stringify(tracker, null, 2)}\n`);
}

export function findRow(tracker: Tracker, id: string): TrackerRow | undefined {
  return tracker.rows.find((row) => row.id === id);
}

export function rowSlug(row: TrackerRow): string {
  return row.company_slug || (row.id ?? "").split("::")[0] || "";
}

export function roleSlug(role: string): string {
  return role.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function makeRowId(companySlug: string, role: string): string {
  return `${companySlug}::${roleSlug(role)}`;
}

/** Python's `quote(path, safe="/-_.~")`, so stored paths stay byte for byte the same. */
export function quotePath(path: string): string {
  return path
    .split("/")
    .map((part) => encodeURIComponent(part).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join("/");
}

/** Percent-decoding that leaves malformed escapes as they are. */
export function unquote(text: string): string {
  return text.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The path with symlinks resolved (macOS /var is /private/var), else as given. */
export function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** Drafts, review reports and render temp files are not submitted CVs. */
function isPipelineStagingFile(path: string, name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === "draft.md" || name.startsWith(".ats-")) return true;
  const stem = lower.includes(".") ? lower.slice(0, lower.lastIndexOf(".")) : lower;
  if (stem === "review" || stem.endsWith("-review") || stem.endsWith("_review")) return true;
  try {
    let head = readFileSync(path).subarray(0, 64);
    if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) head = head.subarray(3);
    return head.toString("utf8").startsWith("# CV Review");
  } catch {
    return false;
  }
}

/** Cover-letter files share the CV name prefix but are not CVs. */
function isLetterFile(name: string): boolean {
  const stem = name.slice(0, name.length - extname(name).length).toLowerCase();
  return stem.endsWith("_letter") || stem.endsWith("-letter");
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/**
 * CV files in one company folder, newest first, as paths under applications/:
 * PDF or DOCX outside `job/`, not a cover letter and not a staging file.
 */
export function cvCandidates(dir: string, companySlug: string): string[] {
  const companyDir = join(dir, companySlug);
  if (!companySlug || !existsSync(companyDir) || !statSync(companyDir).isDirectory()) return [];
  const files = walk(companyDir).filter((path) => {
    const name = path.slice(path.lastIndexOf(sep) + 1);
    return (
      CV_SUFFIXES.has(extname(name).toLowerCase()) &&
      !relative(companyDir, path).split(sep).includes("job") &&
      !isLetterFile(name) &&
      !isPipelineStagingFile(path, name)
    );
  });
  const rel = (path: string) => relative(dir, path).split(sep).join("/");
  return files
    .map((path) => ({ path: rel(path), mtime: statSync(path).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((file) => file.path);
}

/**
 * The row's `cv_file` as an absolute path, or undefined when it is empty,
 * outside applications/, missing, or not a PDF or DOCX.
 */
export function resolveCvFile(dir: string, cvFile: string | undefined): string | undefined {
  if (!cvFile) return undefined;
  const root = real(dir);
  const path = real(join(root, cvFile));
  if (!isInside(root, path)) return undefined;
  if (!existsSync(path) || !statSync(path).isFile() || !CV_SUFFIXES.has(extname(path).toLowerCase())) return undefined;
  return path;
}

/** A row past draft (the application went out) with no CV linked. */
export function rowNeedsCv(row: Pick<TrackerRow, "status" | "applied" | "file">): boolean {
  const status = (row.status || "draft").toLowerCase();
  if (NO_CV_STATUSES.has(status) && !row.applied) return false;
  return row.file?.kind !== "cv";
}

/**
 * Sets a row's `cv_file`; an empty value clears it. Throws TrackerError when
 * the file is not a PDF or DOCX under applications/. The next scan turns
 * `cv_file` into the row's File link and CV date.
 */
export function assignCv(row: TrackerRow, cvFile: string, dir: string): void {
  const value = cvFile.trim();
  if (!value) {
    delete row.cv_file;
    return;
  }
  const path = resolveCvFile(dir, value);
  if (!path) throw new TrackerError(`not a PDF or DOCX under applications/: ${value}`);
  row.cv_file = relative(real(dir), path).split(sep).join("/");
}

/** Rows with an upcoming or past next event, overdue first. */
export function upcomingEvents(rows: TrackerRow[], day: string): TrackerRow[] {
  const at = (row: TrackerRow) => row.next_event?.at || "9999-99-99";
  return rows
    .filter((row) => row.next_event?.at && ["submitted", "interview", "offer"].includes(row.status))
    .sort((a, b) => {
      const keyA = [at(a) <= day ? 0 : 1, at(a), a.company ?? ""] as const;
      const keyB = [at(b) <= day ? 0 : 1, at(b), b.company ?? ""] as const;
      for (let i = 0; i < 3; i++) if (keyA[i] !== keyB[i]) return keyA[i]! < keyB[i]! ? -1 : 1;
      return 0;
    });
}
