import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readReminders, setReminder } from "../src/reminders.ts";
import { deleteDraft } from "../src/scan.ts";
import { readJson, scan, tempData, write } from "./helpers.ts";

it("stores follow-ups and dismissals independently of tracker scans", () => {
  const { apps } = tempData();
  write(join(apps, "acme/job/Engineer at Acme.md"), "Engineer\n");
  scan(apps);
  const tracker = () => readFileSync(join(apps, "tracker.json"), "utf8");
  const before = tracker();
  expect(readReminders(apps).size).toBe(0);
  expect(existsSync(join(apps, "reminders.json"))).toBe(false);
  const reminder = { stage: "submitted", date: "2028-02-29" };
  setReminder(apps, "acme::engineer", reminder);
  setReminder(apps, "northwind::lead", { stage: "assessment", date: null });
  scan(apps);
  expect(tracker()).toBe(before);
  expect(readReminders(apps).get("acme::engineer")).toEqual(reminder);
  deleteDraft(apps, "acme::engineer", { log: () => {} });
  write(join(apps, "acme/job/Engineer at Acme.md"), "Engineer\n");
  scan(apps);
  expect(readJson(apps).rows[0]?.id).toBe("acme::engineer");
  expect(readReminders(apps).has("acme::engineer")).toBe(false);
  expect(readReminders(apps).get("northwind::lead")).toEqual({ stage: "assessment", date: null });
});

it.each(["", "2026-02-29", "2026-04-31", "2026-13-01", "tomorrow"])("rejects %s without changing stored dates", (date) => {
  const { apps } = tempData();
  setReminder(apps, "key", { stage: "submitted", date: "2026-03-01" });
  expect(() => setReminder(apps, "key", { stage: "submitted", date })).toThrow("calendar date");
  expect(readReminders(apps).get("key")?.date).toBe("2026-03-01");
});
