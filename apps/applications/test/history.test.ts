import { expect, it } from "vitest";
import { appendEvent, newEvent, readHistory } from "../src/history.ts";
import { deleteDraft } from "../src/scan.ts";
import { scan, tempData, write } from "./helpers.ts";
import { join } from "node:path";

const id = "acme::engineer";
it("preserves same-time ordering and isolates retries, other rows and replacement drafts", () => {
  const { apps } = tempData();
  const job = join(apps, "acme/job/Engineer at Acme.md");
  write(job, "Engineer\n");
  scan(apps);
  expect(readHistory(apps, id)).toEqual([]);
  const now = new Date(2026, 2, 1, 23);
  const first = { ...newEvent(id, "dashboard", now), note: "First" };
  const second = { ...newEvent(id, "dashboard", now), note: "Second" };
  const other = { ...newEvent("northwind::lead", "cli", now), changes: [{ field: "cv_file" as const, from: "", to: "cv.pdf" }] };
  for (const event of [first, second, other, first]) appendEvent(apps, event);
  expect(readHistory(apps, id)).toEqual([first, second]);
  expect(first.date).toBe("2026-03-01");
  deleteDraft(apps, id, { log: () => {} });
  write(job, "Engineer\n");
  scan(apps);
  expect(readHistory(apps, id)).toEqual([]);
  expect(readHistory(apps, other.rowId)).toEqual([other]);
});
