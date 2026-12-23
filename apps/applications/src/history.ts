import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { localDate, type TrackerRow } from "./tracker.ts";

export type Change = {
  field: "status" | "stage" | "applied" | "applied_date" | "interview" | "cv_file" | "reminder" | "stage_date";
  stage?: string;
  action?: "set" | "snooze" | "done" | "clear";
  from: string;
  to: string;
};

export type HistoryEvent = {
  id: string;
  rowId: string;
  recordedAt: string;
  date: string;
  source: "dashboard" | "cli";
} & ({ changes: Change[] } | { note: string });

export function newEvent(rowId: string, source: HistoryEvent["source"], now = new Date()) {
  return { id: randomUUID(), rowId, recordedAt: now.toISOString(), date: localDate(now), source };
}

// Keep filenames bounded and independent of punctuation in row IDs.
function historyPath(dir: string, rowId: string) {
  return join(dir, ".timeline", createHash("sha256").update(rowId).digest("hex") + ".jsonl");
}

export function readHistory(dir: string, rowId: string): HistoryEvent[] {
  const path = historyPath(dir, rowId);
  if (!existsSync(path)) return [];
  const events = new Map<string, HistoryEvent>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line) continue;
    const event = JSON.parse(line) as HistoryEvent;
    if (event.rowId !== rowId) throw new Error("Timeline belongs to another application");
    if (!events.has(event.id)) events.set(event.id, event);
  }
  return [...events.values()];
}

export function appendEvent(dir: string, event: HistoryEvent): void {
  const path = historyPath(dir, event.rowId);
  if (readHistory(dir, event.rowId).some((entry) => entry.id === event.id)) return;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  appendFileSync(path, JSON.stringify(event) + "\n", { mode: 0o600 });
}

// A later application can reuse the same company and role.
export function archiveHistory(dir: string, rowId: string): void {
  const path = historyPath(dir, rowId);
  if (existsSync(path)) renameSync(path, path + "." + randomUUID() + ".archived");
}

export function recordChanges(
  dir: string, source: HistoryEvent["source"], before: TrackerRow, after: TrackerRow, reminder?: Change,
): void {
  const changes: Change[] = [];
  for (const field of ["status", "stage", "applied", "applied_date", "cv_file"] as const) {
    const from = String(before[field] ?? "");
    const to = String(after[field] ?? "");
    if (from !== to) changes.push({ field, from, to });
  }
  const from = before.next_event?.at ?? "";
  const to = after.next_event?.at ?? "";
  if (from !== to) changes.push({ field: "interview", from, to });
  const dates = { ...before.stage_dates, ...after.stage_dates };
  for (const stage of Object.keys(dates)) {
    const oldDate = before.stage_dates?.[stage] ?? "";
    const date = after.stage_dates?.[stage] ?? "";
    if (oldDate !== date) changes.push({ field: "stage_date", stage, from: oldDate, to: date });
  }
  if (reminder && reminder.from !== reminder.to) changes.push(reminder);
  if (changes.length) appendEvent(dir, { ...newEvent(after.id, source), changes });
}
