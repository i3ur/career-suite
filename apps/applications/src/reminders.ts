import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ISO_DATE, TrackerError } from "./tracker.ts";

/** null means dismissed for this stage. No entry means use the default. */
export interface Reminder {
  stage: string;
  date: string | null;
}

export function validReminderDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value + "T");
}

function validate(reminder: Reminder): void {
  if (typeof reminder?.stage !== "string" || (reminder.date !== null && !validReminderDate(reminder.date))) {
    throw new TrackerError("Invalid follow-up reminder. Use a valid calendar date (YYYY-MM-DD).");
  }
}

export function readReminders(dir: string): Map<string, Reminder> {
  const path = join(dir, "reminders.json");
  if (!existsSync(path)) return new Map();
  const data = JSON.parse(readFileSync(path, "utf8")) as Record<string, Reminder>;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TrackerError("Invalid reminders.json");
  const entries = Object.entries(data);
  for (const [, reminder] of entries) validate(reminder);
  return new Map(entries);
}

function save(dir: string, reminders: Map<string, Reminder>): void {
  const path = join(dir, "reminders.json");
  const temp = path + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(Object.fromEntries(reminders), null, 2) + "\n", { mode: 0o600 });
  renameSync(temp, path);
}

export function setReminder(dir: string, id: string, reminder: Reminder): void {
  validate(reminder);
  const reminders = readReminders(dir);
  reminders.set(id, reminder);
  save(dir, reminders);
}

export function removeReminder(dir: string, id: string): void {
  const reminders = readReminders(dir);
  if (reminders.delete(id)) save(dir, reminders);
}
