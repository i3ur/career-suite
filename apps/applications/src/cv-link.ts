/**
 * The CV that was sent for a tracker row. The tracker never guesses it: the
 * user names it, and these commands store it as the row's `cv_file`.
 */
import { recordChanges } from "./history.ts";
import { updateTracker, type Log } from "./scan.ts";
import {
  ISO_DATE,
  TrackerError,
  assignCv,
  cvCandidates,
  findRow,
  readTracker,
  rowNeedsCv,
  rowSlug,
  today,
  writeTracker,
  type TrackerRow,
} from "./tracker.ts";

export interface CvList {
  id: string;
  company: string;
  role: string;
  status: string;
  cv_file: string | null;
  candidates: string[];
}

function mustFind(dir: string, id: string) {
  const tracker = readTracker(dir);
  const row = findRow(tracker, id);
  if (!row) throw new TrackerError(`unknown row ${id}`);
  return { tracker, row };
}

export function listCvs(dir: string, id: string): CvList {
  const { row } = mustFind(dir, id);
  return {
    id,
    company: row.company,
    role: row.role,
    status: row.status,
    cv_file: row.cv_file || null,
    candidates: cvCandidates(dir, rowSlug(row)),
  };
}

/**
 * Stores `file` (a number from `listCvs`, or a path under applications/) as
 * the row's CV, then rescans. `applied` also marks the row applied, on
 * `appliedDate` or today.
 */
export function setCv(
  dir: string,
  id: string,
  file: string,
  options: { applied?: boolean; appliedDate?: string; log?: Log } = {},
): TrackerRow {
  const { tracker, row } = mustFind(dir, id);
  const before = { ...row };
  let path = file;
  if (/^\d+$/.test(file)) {
    const candidates = cvCandidates(dir, rowSlug(row));
    const index = Number(file) - 1;
    if (index < 0 || index >= candidates.length) throw new TrackerError(`no file ${file}: \`list ${id}\` shows ${candidates.length}`);
    path = candidates[index]!;
  }
  assignCv(row, path, dir);
  if (options.applied) {
    const date = options.appliedDate ?? "";
    if (date && !ISO_DATE.test(date)) throw new TrackerError(`--date must be YYYY-MM-DD: ${date}`);
    row.applied = true;
    row.applied_date = date || row.applied_date || today();
    if (["draft", "expired"].includes(row.status || "draft")) row.status = "submitted";
  }
  writeTracker(dir, tracker);
  updateTracker(dir, { log: options.log });
  const saved = mustFind(dir, id).row;
  recordChanges(dir, "cli", before, saved);
  return saved;
}

export function clearCv(dir: string, id: string, options: { log?: Log } = {}): TrackerRow {
  const { tracker, row } = mustFind(dir, id);
  const before = { ...row };
  assignCv(row, "", dir);
  writeTracker(dir, tracker);
  updateTracker(dir, { log: options.log });
  const saved = mustFind(dir, id).row;
  recordChanges(dir, "cli", before, saved);
  return saved;
}

/** Applied rows with no CV. */
export function missingCvs(dir: string): { id: string; company: string; role: string; status: string }[] {
  return readTracker(dir)
    .rows.filter(rowNeedsCv)
    .map((row) => ({ id: row.id, company: row.company, role: row.role, status: row.status }));
}
