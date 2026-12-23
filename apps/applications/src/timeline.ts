import { readHistory, type Change } from "./history.ts";
import type { TrackerRow } from "./tracker.ts";

export interface TimelineEntry {
  date: string;
  source: "dashboard" | "cli" | "tracker" | "note";
  lines: string[];
}

const label = (value: string) => value.replaceAll("_", " ");
const transition = (from: string, to: string) => [from, to || "cleared"].filter(Boolean).join(" → ");

function describe(change: Change): string {
  const { field, from, to } = change;
  switch (field) {
    case "applied": return to === "true" ? "Marked applied" : "Unchecked Applied";
    case "applied_date": return "Application date · " + transition(from, to);
    case "status": return "Status · " + label(transition(from, to));
    case "stage": return "Furthest stage · " + label(transition(from, to));
    case "stage_date": return label(change.stage ?? "") + " date · " + transition(from, to);
    case "cv_file": return "Assigned CV · " + transition(from, to);
    case "interview": return "Interview schedule · " + transition(from, to);
    case "reminder":
      if (change.action === "done") return "Reminder dismissed";
      if (change.action === "snooze") return "Reminder snoozed · " + transition(from, to);
      return "Reminder · " + transition(from, to);
  }
}

/** Merge known dates at read time. Never manufacture events during scans. */
export function timeline(dir: string, row: TrackerRow): TimelineEntry[] {
  const events = readHistory(dir, row.id);
  const changes = events.flatMap(event => "changes" in event ? event.changes : []);
  const entries: TimelineEntry[] = [];
  function fact(date: string, line: string) {
    entries.push({ date, source: "tracker", lines: [line] });
  }
  if (row.applied && !changes.some(c => c.field === "applied" || c.field === "applied_date")) {
    fact(row.applied_date || "", "Applied");
  }
  const scheduled = row.next_event?.at;
  if (scheduled && !changes.some(c => c.field === "interview" && c.to === scheduled)) {
    fact(scheduled, "Interview scheduled");
  }
  const stages = new Set([...Object.keys(row.stage_dates ?? {}), row.stage]);
  for (const stage of stages) {
    if (!stage) continue;
    const date = row.stage_dates?.[stage] || "";
    if (changes.some(c => c.field === "stage_date" && c.stage === stage && c.to === date)) continue;
    if (!date && changes.some(c => c.field === "stage" && c.to === stage)) continue;
    // The board also stores the scheduled date in stage_dates.
    if (stage === row.stage && date && date === scheduled) {
      fact("", "Recorded stage · " + label(stage));
      continue;
    }
    fact(date, "Recorded stage · " + label(stage));
  }
  for (const event of events) {
    if ("note" in event) {
      entries.push({ date: event.date, source: "note", lines: [event.note] });
      continue;
    }
    const lines = event.changes
      .filter(c => c.field !== "stage_date" || !event.changes.some(other => other.field === "interview" && other.to === c.to))
      .map(describe);
    if (lines.length) entries.push({ date: event.date, source: event.source, lines });
  }
  // Stable sort preserves entry order within a day and keeps unknown dates at the end.
  return entries.sort((a, b) => (a.date || "unknown").localeCompare(b.date || "unknown"));
}
