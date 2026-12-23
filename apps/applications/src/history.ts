import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { localDate } from "./tracker.ts";

export type Change = {
  field: "status" | "stage" | "applied" | "applied_date" | "interview" | "cv_file" | "reminder" | "stage_date";
  stage?: string;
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
