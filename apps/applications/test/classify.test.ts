import { describe, expect, it } from "vitest";
import { classifyApplication } from "../src/classify.ts";

const submitted = Object.freeze({
  applied: true, applied_date: "2026-03-01", status: "submitted", stage: "",
  stage_dates: Object.freeze({}), next_event: null,
});
const today = "2026-03-16";

describe("classifyApplication", () => {
  it.each([
    ["2026-03-01", "Waiting"],
    ["2026-03-15", "Waiting"],
    ["2026-03-16", "Follow-up due"],
  ])("on %s only the action depends on elapsed days", (day, action) => {
    expect(classifyApplication(submitted, day)).toEqual({
      column: "applied", action, active: true, response: "unknown", conflict: false,
    });
  });

  it.each(["", "2026-02-30", "2026-03-17", "invalid"])("asks to check application date %s", (applied_date) => {
    expect(classifyApplication({ ...submitted, applied_date }, today)).toMatchObject({
      column: "applied", action: "Check date", active: true, response: "unknown",
    });
  });

  it.each([
    ["draft", "", false, "backlog", false, "unknown"],
    ["expired", "", false, "closed", false, "unknown"],
    ["submitted", "no_response", true, "noresponse", false, "no_response"],
    ["rejected", "screen_reject", true, "closed", false, "responded"],
    ["rejected", "technical_interview", true, "closed", false, "responded"],
    ["withdrawn", "offer", true, "closed", false, "responded"],
    ["withdrawn", "", true, "closed", false, "unknown"],
    ["interview", "assessment", true, "waiting", true, "responded"],
    ["offer", "offer", true, "offer", true, "responded"],
  ] as const)("classifies %s with stage %s", (status, stage, applied, column, active, response) => {
    expect(classifyApplication({ ...submitted, status, stage, applied }, today)).toMatchObject({
      column, active, response, conflict: false,
    });
  });

  it.each([
    [null, "waiting", "Waiting for feedback"],
    [{ at: "2026-03-15" }, "waiting", "Update interview outcome"],
    [{ at: today }, "scheduled", null],
    [{ at: "2026-03-17" }, "scheduled", null],
  ] as const)("accepts a late recruiter call with event %j", (next_event, column, action) => {
    const row = { ...submitted, status: "interview", stage: "recruiter_call", stage_dates: { no_response: today }, next_event };
    expect(classifyApplication(row, today)).toEqual({ column, action, active: true, response: "responded", conflict: false });
  });

  it("flags silence after a recorded reply without changing history or counting a nonresponse", () => {
    const row = Object.freeze({ ...submitted, stage: "no_response", stage_dates: Object.freeze({ assessment: today }) });
    expect(classifyApplication(row, today)).toMatchObject({ conflict: true, response: "unknown" });
  });

  it.each([{ applied: false }, { status: "draft" }, { stage: "invalid" }, { status: "offer", stage: "no_response" }])(
    "flags inconsistent fields %j", (fields) => {
      expect(classifyApplication({ ...submitted, ...fields }, today).conflict).toBe(true);
    },
  );
});
