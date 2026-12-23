import { join } from "node:path";
import { expect, it } from "vitest";
import { newEvent, appendEvent } from "../src/history.ts";
import { timeline } from "../src/timeline.ts";
import { readJson, scan, setFields, tempData, write } from "./helpers.ts";

it("merges legacy facts and events once without guessing missing dates or interview attendance", () => {
  const { apps } = tempData();
  const id = "acme::engineer";
  write(join(apps, "acme/job/Engineer at Acme.md"), "Engineer\n");
  scan(apps);
  const read = () => timeline(apps, readJson(apps).rows[0]!);
  expect(read()).toEqual([]);
  setFields(apps, id, {
    applied: true, applied_date: "2026-03-01", status: "interview", stage: "technical_interview",
    stage_dates: { recruiter_call: "2026-03-03" }, next_event: { at: "2026-03-10", kind: "interview" },
  });
  expect(read()).toEqual([
    { date: "2026-03-01", source: "tracker", lines: ["Applied"] },
    { date: "2026-03-03", source: "tracker", lines: ["Recorded stage · recruiter call"] },
    { date: "2026-03-10", source: "tracker", lines: ["Interview scheduled"] },
    { date: "", source: "tracker", lines: ["Recorded stage · technical interview"] },
  ]);
  appendEvent(apps, {
    ...newEvent(id, "dashboard", new Date(2026, 2, 6)),
    changes: [
      { field: "stage", from: "recruiter_call", to: "technical_interview" },
      { field: "stage_date", stage: "technical_interview", from: "", to: "2026-03-10" },
      { field: "interview", from: "", to: "2026-03-10" },
    ],
  });
  const result = read();
  expect(result).toHaveLength(3);
  expect(result[2]).toEqual({ date: "2026-03-06", source: "dashboard", lines: [
    "Furthest stage · recruiter call → technical interview", "Interview schedule · 2026-03-10",
  ] });
  scan(apps);
  scan(apps);
  expect(read()).toEqual(result);
});
