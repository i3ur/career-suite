import type { Reminder } from "./reminders.ts";
import { ISO_DATE, STAGES, STATUSES, type TrackerRow } from "./tracker.ts";

type Row = Pick<TrackerRow, "applied" | "applied_date" | "status" | "stage" | "stage_dates" | "next_event">;

export interface ApplicationClassification {
  column: "backlog" | "applied" | "scheduled" | "waiting" | "offer" | "noresponse" | "closed";
  action: "Waiting" | "Follow-up due" | "Check date" | "Update interview outcome" | "Waiting for feedback" | null;
  active: boolean;
  response: "unknown" | "no_response" | "responded";
  conflict: boolean;
}

// Interpret local date labels as UTC midnights so daylight saving cannot shift the day count.
function dayNumber(date: string): number {
  if (!ISO_DATE.test(date)) return NaN;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(date) ? time / 86_400_000 : NaN;
}

export function followUpDate(applied: string): string {
  const day = dayNumber(applied);
  return Number.isFinite(day) ? new Date((day + 15) * 86_400_000).toISOString().slice(0, 10) : "";
}

const interviewStages = new Set(["assessment", "recruiter_call", "technical_interview", "final_round"]);

function boardColumn(row: Row, today: string): ApplicationClassification["column"] {
  const { status, stage } = row;
  if (status === "draft") return "backlog";
  if (["expired", "withdrawn", "rejected"].includes(status)) return "closed";
  if (status === "offer" || stage === "offer") return "offer";
  if (status === "interview" || interviewStages.has(stage) || (!stage && row.next_event)) {
    return row.next_event && dayNumber(row.next_event.at) >= dayNumber(today) ? "scheduled" : "waiting";
  }
  if (stage === "no_response") return "noresponse";
  if (stage === "screen_reject") return "closed";
  return "applied";
}

/** Recorded outcomes are independent of the day the report runs. */
export function hasReply(row: Row): boolean {
  return (!!row.stage && row.stage !== "no_response") ||
    ["interview", "offer", "rejected"].includes(row.status) ||
    STAGES.some((stage) => stage !== "no_response" && row.stage_dates?.[stage]);
}

export function responseCategory(row: Row): ApplicationClassification["response"] {
  if (!row.applied || !STAGES.some((stage) => stage === row.stage)) return "unknown";
  if (row.stage !== "no_response") return "responded";
  return hasReply(row) || row.next_event ? "unknown" : "no_response";
}

/** Derive display state without inferring an employer response from elapsed time. */
export function classifyApplication(row: Row, today: string): ApplicationClassification {
  const { applied, status, stage } = row;
  const column = boardColumn(row, today);
  const knownStage = STAGES.some((s) => s === stage);
  const unsent = status === "draft" || status === "expired";
  const response = responseCategory(row);
  const conflictingSilence = stage === "no_response" && response === "unknown";
  const conflict = !STATUSES.some((s) => s === status) || (!!stage && !knownStage) ||
    applied === unsent || (!applied && !!stage) || conflictingSilence ||
    (stage === "screen_reject" && status !== "rejected") ||
    (status === "offer" && !!stage && stage !== "offer") ||
    (status === "interview" && stage === "offer");

  let action: ApplicationClassification["action"] = null;
  if (column === "applied" && !stage) {
    const due = followUpDate(row.applied_date);
    if (!due || row.applied_date > today) action = "Check date";
    else action = today >= due ? "Follow-up due" : "Waiting";
  } else if (column === "waiting") {
    action = row.next_event ? "Update interview outcome" : "Waiting for feedback";
  }

  return {
    column,
    action,
    active: column === "applied" || column === "scheduled" || column === "waiting" || column === "offer",
    response,
    conflict,
  };
}

/** A scheduled interview takes precedence over an application reminder, even without a stage yet. */
export function reminderStage(row: Row): string {
  return row.stage || (row.status === "interview" || row.next_event ? "interview" : row.status);
}

export function dashboardRow(row: TrackerRow, day: string, saved?: Reminder) {
  const classification = classifyApplication(row, day);
  const { column } = classification;
  if (!row.applied || !["applied", "waiting", "scheduled"].includes(column) || row.stage === "no_response") {
    return { ...row, classification, reminder: null };
  }
  const override = saved?.stage === reminderStage(row) ? saved : undefined;
  const defaultDate = column === "applied" && classification.action !== "Check date" ? followUpDate(row.applied_date) : "";
  const date = override ? override.date : defaultDate || null;
  const done = override?.date === null;
  if (date && date <= day && column !== "scheduled") classification.action = "Follow-up due";
  else if (override && classification.action === "Follow-up due") classification.action = "Waiting";
  return { ...row, classification, reminder: { date, done } };
}

type TodayRow = Pick<TrackerRow, "id" | "next_event" | "applied_date" | "stage" | "stage_dates"> & {
  classification: ApplicationClassification;
  reminder?: { date: string | null } | null;
};
type Item = { id: string; date: string };

export function todaySections(rows: TodayRow[], day: string) {
  const upcoming: Item[] = [];
  const past: Item[] = [];
  const feedback: Item[] = [];
  const followUps: Item[] = [];
  for (const row of rows) {
    const { id, classification: { active, action, column } } = row;
    if (!active) continue;
    const date = row.next_event?.at;
    if (action === "Follow-up due") {
      followUps.push({ id, date: row.reminder?.date ?? followUpDate(row.applied_date) });
    } else if (date && (column === "scheduled" || column === "waiting")) {
      const days = dayNumber(date) - dayNumber(day);
      if (days < 0) past.push({ id, date });
      else if (days <= 7) upcoming.push({ id, date });
    } else if (column === "waiting") {
      feedback.push({ id, date: row.stage_dates?.[row.stage] || "" });
    }
  }
  const byDate = (a: Item, b: Item) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
  return { upcoming: upcoming.sort(byDate), past: past.sort(byDate), feedback, followUps: followUps.sort(byDate) };
}
