import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readVersion, readVersions } from "../src/index.ts";

/** A CV sent before the current bank format, as the app wrote it then. Its Claim ids are in no bank. */
const cvs = join(import.meta.dirname, "fixtures", "sent-cvs");

describe("CVs sent before the current bank format", () => {
  test("are still read whole, with what was sent, when and where", () => {
    const version = readVersion("CV-ACME-LEAD", 3, cvs)!;
    expect(version).toMatchObject({
      id: "CV-ACME-LEAD-r3", cv: "CV-ACME-LEAD", revision: 3, approved: "2026-11-18", reviewed: "2026-11-18", sent: "2026-11-19",
      template: "ats", application: "acme", model: "claude-sonnet-5-5",
      accepted: [{ at: "summary.0", reason: "Adds ships.", text: "Lead engineer who ships" }],
    });
    const { draft } = version;
    expect(draft).toMatchObject({ job: "JOB-ACME-LEAD", setup: "", headline: "Lead Engineer", descriptor: "Go · Kubernetes", relocation: true, condensed: ["ROLE-OLD-2010"] });
    expect(draft.header[0]).toEqual({ text: "Alex Example", claims: ["CLM-PROFILE-NAME-01"] });
    expect(draft.roles[0]).toEqual({
      role: "ROLE-ACME-2020", heading: "Acme — Lead Engineer", dates: "August 2020–Present", claims: ["CLM-ACME-TITLE-01"],
      bullets: [{ text: "Lead 3 developers", claims: ["CLM-ACME-TEAM-01"] }],
    });
    expect(draft.projects).toEqual([{ name: "Route planner", dates: "2024–Present", bullets: [{ text: "Go", claims: ["CLM-SKILL-GO-01"] }] }]);
    expect([draft.summary, draft.skills, draft.education, draft.languages].map((s) => s.length)).toEqual([1, 1, 1, 1]);
  });

  test("are listed per CV; another CV or revision has none", () => {
    expect(readVersions("CV-ACME-LEAD", cvs).map((v) => v.revision)).toEqual([3]);
    expect(readVersions("CV-ACME", cvs)).toEqual([]);
    expect(readVersion("CV-ACME-LEAD", 4, cvs)).toBeUndefined();
  });
});
