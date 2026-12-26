import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CvApp, draftJobFromPath, FitTable, jobIdFromPath, SetupTable, StaleFit } from "../src/client/CvApp.tsx";
import { applicationSlug, ApprovalStatus, canApprove, DraftEditor, ExportStatus, ExtraClaims, ReviewStatus, RevisionList, toEdit } from "../src/client/DraftPage.tsx";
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

  test("the fit table shows each line's verdict, reasoning, evidence and gap file", () => {
    const fit: FitView = {
      checked: "2026-11-17",
      summary: "Some fit.",
      stale: false,
      counts: { strong: 1, partial: 0, gap: 1, mustStrong: 1, musts: 2 },
      cvClaims: [],
      rows: [
        { ref: "R1", requirement: "Go", need: "must", verdict: "strong", claims: [{ id: "CONTRIBUTION-GO", text: "Wrote Go services" }], reasoning: "You wrote Go." },
        { ref: "R2", requirement: "Kubernetes", need: "must", verdict: "gap", claims: [], reasoning: "No evidence.", gap: { id: "GAP-X-R2", status: "closed" } },
      ],
    };
    const html = renderToStaticMarkup(<FitTable fit={fit} />);
    for (const text of ["strong", "You wrote Go.", "CONTRIBUTION-GO", "Wrote Go services", "GAP-X-R2", "closed by you"]) expect(html).toContain(text);
  });

  test("the draft editor shows each line with its evidence, warnings and the unused evidence to add", () => {
    const view: DraftView = {
      revisionToken: "token", availableWordings: [],
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["PERSON.name"] }],
        summary: [], skills: [], education: [], languages: [],
        roles: [{ role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: ["ROLE-ACME.title"], bullets: [{ text: "Wrote Go", claims: ["CONTRIBUTION-GO"] }] }],
      },
      issues: [{ code: "not-allowed", level: "warning", at: "role.ROLE-ACME.0", message: "Wording not approved: CONTRIBUTION-GO." }],
      claims: {
        "PERSON.name": { id: "PERSON.name", text: "Ada Example", wordings: ["Ada Example"], approved: true, allowed: true },
        "ROLE-ACME.title": { id: "ROLE-ACME.title", text: "Lead", wordings: ["Lead"], approved: true, allowed: true },
        "CONTRIBUTION-GO": { id: "CONTRIBUTION-GO", text: "Wrote Go services", wordings: ["Wrote Go services"], approved: false, allowed: true },
        "CONTRIBUTION-K8S": { id: "CONTRIBUTION-K8S", text: "Ran Kubernetes", wordings: [], approved: true, allowed: true },
      },
      unused: ["CONTRIBUTION-K8S"], addable: [],
      fitChecked: "2026-11-17",
      title: "Lead · Acme",
      versions: [],
    };
    const html = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ["Acme — Lead", "Wrote Go", "CONTRIBUTION-GO", "Wording not approved: CONTRIBUTION-GO.", "Use an approved wording", "Add a line from unused evidence", "CONTRIBUTION-K8S: Ran Kubernetes"])
      expect(html).toContain(text);
  });

  test("the draft editor shows projects and lets heading-only roles merge into the Earlier roles line", () => {
    const view: DraftView = {
      revisionToken: "token", availableWordings: [],
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["PERSON.name"] }],
        summary: [], skills: [], education: [], languages: [],
        roles: [
          { role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: [], bullets: [{ text: "Wrote Go", claims: ["CONTRIBUTION-GO"] }] },
          { role: "ROLE-OLD", heading: "Old Co — Developer", dates: "January 2010–March 2012", claims: [], bullets: [] },
        ],
        condensed: ["ROLE-OLD"],
        projects: [{ name: "Route planner", dates: "2024–Present", bullets: [{ text: "Built a planner", claims: ["CONTRIBUTION-PLAN"] }] }],
      },
      earlier: "Developer, Old Co (2010–2012)",
      issues: [{ code: "not-allowed", level: "warning", at: "project.0.0", message: "CONTRIBUTION-PLAN belongs to a Role." }],
      claims: { "CONTRIBUTION-PLAN": { id: "CONTRIBUTION-PLAN", text: "Built a planner", wordings: [], approved: true, allowed: true } },
      unused: [], addable: [], fitChecked: "2026-11-17", title: "Lead · Acme", versions: [],
    };
    const html = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ["Projects", 'value="Route planner"', 'value="2024–Present"', "Built a planner", "CONTRIBUTION-PLAN belongs to a Role.", "+ Project", "Earlier roles:</strong> Developer, Old Co (2010–2012)"])
      expect(html).toContain(text);
    // Only the heading-only role offers the merge, and it is ticked.
    expect(html.match(/In &quot;Earlier roles&quot;/g)).toHaveLength(1);
    expect(html).toMatch(/checked=""[^>]*\/> In &quot;Earlier roles&quot;/);
  });

  test("the review shows its findings on their lines and in a summary, and says when it is out of date", () => {
    const view: DraftView = {
      revisionToken: "token", availableWordings: [],
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["PERSON.name"] }],
        summary: [{ text: "Led Go work for 5 years", claims: ["CONTRIBUTION-GO"] }], skills: [], education: [], languages: [],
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
        code: [{ code: "number", at: "summary.0", message: 'No cited evidence states "5".' }, { code: "role-heading", at: "role.ROLE-ACME", message: "The dates must read X." }],
        judge: [{ at: "summary.0", text: "Led Go work for 5 years", reason: "Adds 'led'." }],
      },
    };
    const editor = renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />);
    for (const text of ['Review: No cited evidence states &quot;5&quot;.', "Review: says more than its evidence. Adds &#x27;led&#x27;.", "Review: The dates must read X."]) expect(editor).toContain(text);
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
      revisionToken: "token", availableWordings: [],
      draft: {
        id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-17", edited: "2026-11-18",
        header: [{ text: "Ada Example", claims: ["PERSON.name"] }], summary: [], skills: [], education: [], languages: [], roles: [],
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
      header: [{ text: "Ada Example", claims: ["PERSON.name"] }], summary: [{ text: "Led Go work", claims: ["CONTRIBUTION-GO"] }], skills: [], education: [], languages: [], roles: [],
    };
    const review = {
      id: "REVIEW-GENERIC-UNITY", cv: "CV-GENERIC-UNITY", revision: 3, checked: "2026-11-18", result: "blocked" as const, judged: 1, code: [],
      judge: [{ at: "summary.0", text: "Led Go work", reason: "Adds 'led'." }],
    };
    const view: DraftView = {
      revisionToken: "token", availableWordings: [], draft, issues: [], claims: {}, unused: [], addable: [], fitChecked: "", title: "Unity", review, versions: [] };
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
    const versions = renderToStaticMarkup(<RevisionList target="SETUP-UNITY" versions={approved.versions} />);
    for (const text of ["Revision 3", 'href="/api/cv/setups/SETUP-UNITY/versions/3/pdf"', "Revision 1", "not sent"]) expect(versions).toContain(text);
    expect(renderToStaticMarkup(<DraftEditor view={view} edit={toEdit(view)} dirty={false} onChange={() => {}} />)).toContain('value="Staff Unity Engineer"');
    expect(applicationSlug("Harbor Lane Interactive")).toBe("harbor-lane-interactive");
    expect(draftJobFromPath("/cv/SETUP-UNITY/draft")).toBe("SETUP-UNITY");
    expect(renderToStaticMarkup(<SetupTable setups={[{ id: "SETUP-UNITY", title: "Unity", headline: "Staff Unity Engineer", descriptor: "", wordings: 12 }]} />)).toContain('href="/cv/SETUP-UNITY/draft"');
  });
});

test("learn page (roadmap 1.9): routed at /cv/learn and linked from /cv", () => {
  expect(renderToStaticMarkup(<CvApp pathname="/cv/learn" />)).toContain("Learn from sent CVs");
  expect(renderToStaticMarkup(<CvApp pathname="/cv" />)).toContain("/cv/learn");
});

test("Evidence beyond the fit: added, kept, and what the user may add", () => {
  const view: DraftView = {
      revisionToken: "token", availableWordings: [],
    draft: {
      id: "CV-ACME", job: "JOB-ACME", setup: "", fit: "2026-11-17", added: ["CONTRIBUTION-EMBED"], headline: "", descriptor: "", relocation: false, revision: 3, created: "2026-11-17", edited: "2026-12-01",
      header: [], summary: [], skills: [], education: [], languages: [],
      roles: [{ role: "ROLE-ACME", heading: "Acme — Lead", dates: "2020–Present", claims: [], bullets: [{ text: "Wrote Go", claims: ["CONTRIBUTION-GO"] }] }],
    },
    issues: [],
    claims: {
      "CONTRIBUTION-GO": { id: "CONTRIBUTION-GO", text: "Wrote Go services", wordings: ["Wrote Go services"], approved: true, allowed: false, kept: true },
      "CONTRIBUTION-EMBED": { id: "CONTRIBUTION-EMBED", text: "Embedded with a partner", wordings: [], approved: true, allowed: true, added: true },
    },
    unused: ["CONTRIBUTION-EMBED"],
    addable: [{ id: "CONTRIBUTION-CONSOLE", text: "Worked with a console maker" }],
    fitChecked: "2026-12-01",
    title: "Lead · Acme",
    versions: [],
  };
  const html = renderToStaticMarkup(<ExtraClaims view={view} disabled={false} onAdd={() => {}} onRemove={() => {}} />);
  for (const text of ["Evidence beyond the fit", "not in fit", "Keep in this CV", "added", "Take back", "CONTRIBUTION-CONSOLE: Worked with a console maker", "Add to this CV"])
    expect(html).toContain(text);
  expect(html).not.toContain("not allowed");
  expect(renderToStaticMarkup(<ExtraClaims view={view} disabled onAdd={() => {}} onRemove={() => {}} />)).toContain("Save or discard your changes first.");
});

test("a fit checked before the requirement list changed asks to check again", () => {
  expect(renderToStaticMarkup(<StaleFit stale />)).toContain("The requirements or evidence changed since this check. Check again.");
  expect(renderToStaticMarkup(<StaleFit stale={false} />)).toBe("");
});
