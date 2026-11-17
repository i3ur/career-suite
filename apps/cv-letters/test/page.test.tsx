import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CvApp, FitTable, jobIdFromPath } from "../src/client/CvApp.tsx";
import type { FitView } from "../src/view.ts";

describe("CV page", () => {
  test("routes /cv to the job list and /cv/JOB-… to a job", () => {
    expect(jobIdFromPath("/cv")).toBeUndefined();
    expect(jobIdFromPath("/cv/JOB-ACME-LEAD")).toBe("JOB-ACME-LEAD");
    expect(jobIdFromPath("/cv/JOB-acme")).toBeUndefined();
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
});
