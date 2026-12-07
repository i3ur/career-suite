import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CvApp, draftJobFromPath, FitTable, jobIdFromPath, SetupTable } from "../src/client/CvApp.tsx";
import { applicationSlug, ApprovalStatus, canApprove, DraftEditor, ExportStatus, ExtraClaims, ReviewStatus, toEdit, Versions } from "../src/client/DraftPage.tsx";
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
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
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
      unused: ["CLM-K8S-01"], addable: [],
      fitChecked: "2026-11-17",
      title: "Lead · Acme",
      versions: [],
    };
    const html = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ["Acme — Lead", "Wrote Go", "CLM-GO-01", "not approved", "Wording not approved: CLM-GO-01.", "Use an approved wording", "Add a line from an unused Claim", "CLM-K8S-01: Ran Kubernetes"])
      expect(html).toContain(text);
  });

  test("the draft editor shows projects and lets heading-only roles merge into the Earlier roles line", () => {
    const view: DraftView = {
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["CLM-NAME-01"] }],
        summary: [], skills: [], education: [], languages: [],
        roles: [
          { role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: [], bullets: [{ text: "Wrote Go", claims: ["CLM-GO-01"] }] },
          { role: "ROLE-OLD", heading: "Old Co — Developer", dates: "January 2010–March 2012", claims: [], bullets: [] },
        ],
        condensed: ["ROLE-OLD"],
        projects: [{ name: "Route planner", dates: "2024–Present", bullets: [{ text: "Built a planner", claims: ["CLM-PLAN-01"] }] }],
      },
      earlier: "Developer, Old Co (2010–2012)",
      issues: [{ code: "project-role", level: "warning", at: "project.0.0", message: "CLM-PLAN-01 belongs to a Role." }],
      claims: { "CLM-PLAN-01": { id: "CLM-PLAN-01", text: "Built a planner", wordings: [], approved: true, allowed: true } },
      unused: [], addable: [], fitChecked: "2026-11-17", title: "Lead · Acme", versions: [],
    };
    const html = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ["Projects", 'value="Route planner"', 'value="2024–Present"', "Built a planner", "CLM-PLAN-01 belongs to a Role.", "+ Project", "Earlier roles:</strong> Developer, Old Co (2010–2012)"])
      expect(html).toContain(text);
    // Only the heading-only role offers the merge, and it is ticked.
    expect(html.match(/In &quot;Earlier roles&quot;/g)).toHaveLength(1);
    expect(html).toMatch(/checked=""[^>]*\/> In &quot;Earlier roles&quot;/);
  });

  test("the review shows its findings on their lines and in a summary, and says when it is out of date", () => {
    const view: DraftView = {
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["CLM-NAME-01"] }],
        summary: [{ text: "Led Go work for 5 years", claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [],
        roles: [{ role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: [], bullets: [] }],
      },
      issues: [],
      claims: {},
      unused: [], addable: [],
      fitChecked: "2026-11-17",
      title: "Lead · Acme",
      versions: [],
      review: {
        id: "REVIEW-ACME", cv: "CV-ACME", revision: 2, checked: "2026-11-18", result: "blocked", judged: 1,
        code: [{ code: "number", at: "summary.0", message: 'No cited Claim states "5".' }, { code: "role-dates", at: "role.ROLE-ACME", message: "The dates must read X." }],
        judge: [{ at: "summary.0", text: "Led Go work for 5 years", reason: "Adds 'led'." }],
      },
    };
    const editor = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ['Review: No cited Claim states &quot;5&quot;.', "Review: says more than its Claims. Adds &#x27;led&#x27;.", "Review: The dates must read X."]) expect(editor).toContain(text);
    const status = renderToStaticMarkup(<ReviewStatus view={view} reviewing={false} />);
    for (const text of ["Review found 3 problems", "<strong>Acme — Lead</strong>", "<strong>Professional Summary, line 1</strong>"]) expect(status).toContain(text);
    const old = renderToStaticMarkup(<ReviewStatus view={{ ...view, review: { ...view.review!, revision: 1 } }} reviewing={false} />);
    expect(old).toContain("out of date");
    expect(renderToStaticMarkup(<DraftEditor view={{ ...view, review: { ...view.review!, revision: 1 } }} edit={toEdit(view)} dirty={false} onChange={() => {}} />)).not.toContain("Review:");
    const clean = renderToStaticMarkup(<ReviewStatus view={{ ...view, review: { ...view.review!, result: "clean", code: [], judge: [] } }} reviewing={false} />);
    expect(clean).toContain("Review clean");
  });

  test("the export status links both files and says when the export is out of date", () => {
    const view: DraftView = {
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["CLM-NAME-01"] }], summary: [], skills: [], education: [], languages: [], roles: [],
      },
      issues: [],
      claims: {},
      unused: [], addable: [],
      fitChecked: "2026-11-17",
      title: "Lead · Acme",
      versions: [],
      export: { id: "EXPORT-ACME", cv: "CV-ACME", revision: 2, template: "ats", exported: "2026-11-18" },
    };
    const templates = [{ id: "ats", name: "ATS, one column", description: "" }];
    const html = renderToStaticMarkup(<ExportStatus view={view} exporting={false} templates={templates} />);
    for (const text of ["Exported revision 2", "ATS, one column", 'href="/api/cv/jobs/JOB-ACME/export/docx"', 'href="/api/cv/jobs/JOB-ACME/export/pdf"', "not approved"])
      expect(html).toContain(text);
    expect(renderToStaticMarkup(<ExportStatus view={{ ...view, export: { ...view.export!, revision: 1 } }} exporting={false} templates={templates} />)).toContain(
      "The export is of revision 1; export again for revision 2",
    );
    expect(renderToStaticMarkup(<ExportStatus view={{ ...view, export: undefined }} exporting={false} templates={templates} />)).toContain("Not exported yet");
  });

  test("approval: judge flags you can approve over, the approved and sent state, and the versions", () => {
    const draft: DraftView["draft"] = {
      id: "CV-GENERIC-UNITY", job: "", setup: "SETUP-UNITY", fit: "", headline: "Staff Unity Engineer", descriptor: "", relocation: false, revision: 3, created: "2026-11-17", edited: "2026-11-18",
      header: [{ text: "Ada Example", claims: ["CLM-NAME-01"] }], summary: [{ text: "Led Go work", claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [], roles: [],
    };
    const review = {
      id: "REVIEW-GENERIC-UNITY", cv: "CV-GENERIC-UNITY", revision: 3, checked: "2026-11-18", result: "blocked" as const, judged: 1, code: [],
      judge: [{ at: "summary.0", text: "Led Go work", reason: "Adds 'led'." }],
    };
    const view: DraftView = { draft, issues: [], claims: {}, unused: [], addable: [], fitChecked: "", title: "Unity", review, versions: [] };
    expect(canApprove(view, [])).toBe(false);
    expect(canApprove(view, ["summary.0"])).toBe(true);
    expect(canApprove({ ...view, review: { ...review, code: [{ code: "number", at: "summary.0", message: "x" }] } }, ["summary.0"])).toBe(false);
    expect(renderToStaticMarkup(<ReviewStatus view={view} reviewing={false} accepted={[]} onAccept={() => {}} />)).toContain("I disagree: approve over this flag");
    expect(renderToStaticMarkup(<ApprovalStatus view={view} />)).toContain("isn&#x27;t approved yet");

    const version = { id: "CV-GENERIC-UNITY-r3", cv: "CV-GENERIC-UNITY", revision: 3, approved: "2026-11-18", reviewed: "2026-11-18", accepted: review.judge };
    const approved: DraftView = { ...view, versions: [{ ...version, sent: "2026-11-19", template: "ats", application: "acme" }, { ...version, id: "CV-GENERIC-UNITY-r1", revision: 1, accepted: [] }] };
    expect(canApprove(approved, ["summary.0"])).toBe(false);
    const status = renderToStaticMarkup(<ApprovalStatus view={approved} />);
    for (const text of ["Approved revision 3 on 2026-11-18, over 1 judge flag you disagreed with", "Marked sent on 2026-11-19 (PDF copied to applications/acme)"]) expect(status).toContain(text);
    const versions = renderToStaticMarkup(<Versions view={approved} />);
    for (const text of ["Revision 3", 'href="/api/cv/setups/SETUP-UNITY/versions/3/pdf"', "Revision 1", "not sent"]) expect(versions).toContain(text);
    expect(renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />)).toContain('value="Staff Unity Engineer"');
    expect(applicationSlug("Harbor Lane Interactive")).toBe("harbor-lane-interactive");
    expect(draftJobFromPath("/cv/SETUP-UNITY/draft")).toBe("SETUP-UNITY");
    expect(renderToStaticMarkup(<SetupTable setups={[{ id: "SETUP-UNITY", title: "Unity", headline: "Staff Unity Engineer", descriptor: "", default: true, claims: 12 }]} />)).toContain('href="/cv/SETUP-UNITY/draft"');
  });
});

describe("letter pages (roadmap 1.8)", () => {
  test("routes /cv/JOB-…/letter and /cv/motivations", async () => {
    const { letterJobFromPath } = await import("../src/client/CvApp.tsx");
    expect(letterJobFromPath("/cv/JOB-ACME-LEAD/letter")).toBe("JOB-ACME-LEAD");
    expect(letterJobFromPath("/cv/SETUP-X/letter")).toBeUndefined();
    expect(jobIdFromPath("/cv/JOB-ACME-LEAD/letter")).toBeUndefined();
    expect(renderToStaticMarkup(<CvApp pathname="/cv/motivations" />)).toContain("Motivations");
    expect(renderToStaticMarkup(<CvApp pathname="/cv/JOB-ACME-LEAD/letter" />)).toContain("Cover letter");
    expect(renderToStaticMarkup(<CvApp pathname="/cv" />)).toContain("Your past motivations");
  });

  test("a motivation splits into passages at blank lines", async () => {
    const { passages } = await import("../src/client/LetterPage.tsx");
    expect(passages("First  reason.\nSame passage.\n\n\nSecond reason.\n")).toEqual(["First reason. Same passage.", "Second reason."]);
  });
});

test("learn page (roadmap 1.9): routed at /cv/learn and linked from /cv", async () => {
  const { proposalOrigin } = await import("../src/client/LearnPage.tsx");
  expect(renderToStaticMarkup(<CvApp pathname="/cv/learn" />)).toContain("Learn from sent CVs");
  expect(renderToStaticMarkup(<CvApp pathname="/cv" />)).toContain("/cv/learn");
  expect(proposalOrigin({ group: "cv-app", sources: ["CV-X", "CV-Y"] })).toBe("CVs sent from this app: CV-X, CV-Y");
  expect(proposalOrigin({ group: "unity-staff", sources: ["acme-games"] })).toBe("Career Tracker's unity-staff CVs: acme-games");
});

test("Claims beyond the fit: added and kept Claims, and the bank Claims to add", () => {
  const view: DraftView = {
    draft: {
      id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", added: ["CLM-EMBED-01"], headline: "", descriptor: "", relocation: false, revision: 3, created: "2026-11-17", edited: "2026-12-01",
      header: [], summary: [], skills: [], education: [], languages: [],
      roles: [{ role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: [], bullets: [{ text: "Wrote Go", claims: ["CLM-GO-01"] }] }],
    },
    issues: [],
    claims: {
      "CLM-GO-01": { id: "CLM-GO-01", text: "Wrote Go services", wordings: ["Wrote Go services"], approved: true, allowed: false, kept: true },
      "CLM-EMBED-01": { id: "CLM-EMBED-01", text: "Embedded with a partner", wordings: [], approved: true, allowed: true, added: true },
    },
    unused: ["CLM-EMBED-01"],
    addable: [{ id: "CLM-NINTENDO-01", text: "Worked with a console maker" }],
    fitChecked: "2026-12-01",
    title: "Lead · Acme",
    versions: [],
  };
  const html = renderToStaticMarkup(<ExtraClaims view={view} disabled={false} onAdd={() => {}} onRemove={() => {}} />);
  for (const text of ["Claims beyond the fit", "not in fit", "Keep in this CV", "added", "Take back", "CLM-NINTENDO-01: Worked with a console maker", "Add to this CV"])
    expect(html).toContain(text);
  expect(html).not.toContain("not allowed");
  expect(renderToStaticMarkup(<ExtraClaims view={view} disabled onAdd={() => {}} onRemove={() => {}} />)).toContain("Save or discard your changes first.");
});
