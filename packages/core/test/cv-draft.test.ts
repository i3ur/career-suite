import { describe, expect, test } from "vitest";
import { condensedProblem, cvDraftId, draftToMarkdown, earlierRolesText, markdownToDraft, numbersIn, renderInput, type CvDraft } from "../src/index.ts";

const ROLE = "ROLE-ACME-2020";
const OLD = "ROLE-OLD-2010";

const draft = (): CvDraft => ({
  id: "CV-ACME-LEAD",
  job: "JOB-ACME-LEAD",
  setup: "",
  fit: "2026-11-17",
  headline: "Lead Engineer",
  descriptor: "",
  relocation: false,
  revision: 1,
  created: "2026-11-17",
  edited: "2026-11-17",
  condensed: [OLD],
  header: [{ text: "Ada Example", claims: ["PERSON.name"] }],
  summary: [{ text: "Lead engineer who ships", claims: ["CONTRIBUTION-API"] }],
  skills: [{ text: "Go", claims: ["SKILL-GO"] }],
  roles: [
    { role: ROLE, heading: "Acme — Lead Engineer", dates: "August 2020–Present", claims: ["ROLE-ACME-2020.title"], bullets: [{ text: "Lead 3 developers", claims: ["RESPONSIBILITY-TEAM"] }] },
    { role: OLD, heading: "Old Co — Developer", dates: "January 2010–March 2012", claims: ["ROLE-OLD-2010.title"], bullets: [] },
  ],
  projects: [{ name: "Route planner", dates: "2024–Present", bullets: [{ text: "Go", claims: ["SKILL-GO"] }] }],
  education: [],
  languages: [{ text: "English — Fluent", claims: ["PERSON.languages.english"] }],
});

describe("a draft as Markdown", () => {
  test("keeps each line's evidence in a comment, and each Role's heading", () => {
    const text = draftToMarkdown(draft());
    expect(text).toContain("# Ada Example <!-- PERSON.name -->");
    expect(text).toContain("### Acme — Lead Engineer <!-- ROLE-ACME-2020 ROLE-ACME-2020.title -->\nAugust 2020–Present\n\n- Lead 3 developers <!-- RESPONSIBILITY-TEAM -->");
    expect(text).toContain("### Old Co — Developer");
    expect(text).toContain("## Projects\n\n### Route planner\n2024–Present\n\n- Go <!-- SKILL-GO -->\n\n## Education");
  });

  test("printed, the condensed Roles are one line, and the renderer gets no ids", () => {
    const printed = draftToMarkdown(draft(), { printed: true });
    expect(printed).not.toContain("### Old Co");
    expect(printed).toContain("**Earlier roles:** Developer, Old Co (2010–2012)");
    expect(earlierRolesText(draft())).toBe("Developer, Old Co (2010–2012)");
    const input = renderInput(draft(), { citations: false, omitEmpty: true });
    expect(input).toContain("# Ada Example\n**Lead Engineer**\n");
    expect(input).not.toContain("<!--");
    expect(input).not.toContain("## Education");
  });

  test("reads back a line without a citation", () => {
    const { header: _h, summary: _s, skills: _k, roles: _r, education: _e, languages: _l, projects: _p, ...meta } = draft();
    expect(markdownToDraft(meta, "# Ada\n\n## Professional Summary\n\nA line of my own").summary).toEqual([{ text: "A line of my own", claims: [] }]);
  });
});

test("condensed Roles must be the oldest run and have no lines", () => {
  const d = draft();
  expect(condensedProblem(d)).toBeUndefined();
  expect(condensedProblem({ ...d, condensed: [ROLE] })).toContain("A condensed Role prints no lines");
  expect(condensedProblem({ ...d, roles: d.roles.map((r) => ({ ...r, bullets: [] })), condensed: [ROLE] })).toContain("Only the oldest Roles");
  expect(condensedProblem({ ...d, condensed: ["ROLE-NOPE"] })).toContain("Not a Role of this draft");
});

test("a job CV and a generic CV get different file names", () => {
  expect([cvDraftId("JOB-X"), cvDraftId("SETUP-X")]).toEqual(["CV-X", "CV-GENERIC-X"]);
});

test("numbersIn reads standalone numbers, spelled-out ones as digits, and skips names like S3 or 3D", () => {
  expect(numbersIn("Reduced crashes from 2.56% to 0.22% for 20+ years, ~3 months, two engineers")).toEqual(["2.56", "0.22", "20", "3", "2"]);
  expect(numbersIn("AWS (S3, EC2), 3D, B1, X-Ray")).toEqual([]);
  expect(numbersIn("10,000 users")).toEqual(["10000"]);
});
