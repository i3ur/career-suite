import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CvApp, draftJobFromPath, FitTable, jobIdFromPath } from "../src/client/CvApp.tsx";
import { DraftEditor, toEdit } from "../src/client/DraftPage.tsx";
import type { DraftView, FitView } from "../src/view.ts";

describe("CV page", () => {
  test("routes /cv to the job list and /cv/JOB-… to a job", () => {
    expect(jobIdFromPath("/cv")).toBeUndefined();
    expect(jobIdFromPath("/cv/JOB-ACME-LEAD")).toBe("JOB-ACME-LEAD");
    expect(jobIdFromPath("/cv/JOB-acme")).toBeUndefined();
    expect(draftJobFromPath("/cv/JOB-ACME-LEAD/draft")).toBe("JOB-ACME-LEAD");
    expect(draftJobFromPath("/cv/JOB-ACME-LEAD")).toBeUndefined();
    expect(renderToStaticMarkup(<CvApp pathname="/cv" />)).toContain("Save job");
  });

  test("the fit table shows each line's verdict, reasoning, Claims and gap file", () => {
    const fit: FitView = {
      checked: "2026-11-17",
      summary: "Some fit.",
      counts: { strong: 1, partial: 0, gap: 1, mustStrong: 1, musts: 2 },
      cvClaims: [],
      rows: [
        { ref: "R1", requirement: "Go", need: "must", verdict: "strong", claims: [{ id: "CLM-GO-01", text: "Wrote Go services" }], reasoning: "You wrote Go." },
        { ref: "R2", requirement: "Kubernetes", need: "must", verdict: "gap", claims: [], reasoning: "No claim.", gap: { id: "GAP-X-R2", status: "closed" } },
      ],
    };
    const html = renderToStaticMarkup(<FitTable fit={fit} />);
    for (const text of ["strong", "You wrote Go.", "CLM-GO-01", "Wrote Go services", "GAP-X-R2", "closed by you"]) expect(html).toContain(text);
  });

  test("the draft editor shows each line with its Claims, warnings and the unused Claims to add", () => {
    const view: DraftView = {
      draft: {
        id: "CV-ACME", job: "JOB-ACME", fit: "2026-11-17", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["CLM-NAME-01"] }],
        summary: [], skills: [], education: [], languages: [],
        roles: [{ role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: ["CLM-ACME-TITLE-01"], bullets: [{ text: "Wrote Go", claims: ["CLM-GO-01"] }] }],
      },
      issues: [{ code: "wording-not-approved", level: "warning", at: "role.ROLE-ACME.0", message: "Wording not approved: CLM-GO-01." }],
      claims: {
        "CLM-NAME-01": { id: "CLM-NAME-01", text: "Ada Example", wordings: ["Ada Example"], approved: true, allowed: true },
        "CLM-ACME-TITLE-01": { id: "CLM-ACME-TITLE-01", text: "Lead", wordings: ["Lead"], approved: true, allowed: true },
        "CLM-GO-01": { id: "CLM-GO-01", text: "Wrote Go services", wordings: ["Wrote Go services"], approved: false, allowed: true },
        "CLM-K8S-01": { id: "CLM-K8S-01", text: "Ran Kubernetes", wordings: [], approved: true, allowed: true },
      },
      unused: ["CLM-K8S-01"],
      fitChecked: "2026-11-17",
    };
    const html = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ["Acme — Lead", "Wrote Go", "CLM-GO-01", "not approved", "Wording not approved: CLM-GO-01.", "Use an approved wording", "Add a line from an unused Claim", "CLM-K8S-01: Ran Kubernetes"])
      expect(html).toContain(text);
  });
});
