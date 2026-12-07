import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  allowedClaims,
  buildDraft,
  checkDraft,
  codeCheck,
  condensedProblem,
  draftClaims,
  draftToMarkdown,
  earlierRolesText,
  reviewLines,
  keptClaims,
  readDraft,
  writeDraft,
  type CvDraft,
  type Fit,
} from "../src/index.ts";
import { v2 } from "../src/index.ts";

type F = Record<string, string | string[]>;

function entity(id: string, kind: string, fields: F): v2.Entity {
  return { id, kind, fields, body: "", file: `${kind}s/${id}.md`, text: "" };
}

function claim(id: string, statement: string, wording: string[], extra: F = {}): v2.Entity {
  const fields: F = { type: "experience", statement, wording, visibility: "public_cv", role_tags: ["staff_tl"], ...extra };
  if (!("approved" in extra)) fields.approved = v2.approvalHash(statement, wording);
  return entity(id, "claim", fields);
}

const ROLE = "ROLE-ACME-2020";
const OLD = "ROLE-OLD-2010";

const bank = new v2.BankV2("/bank", undefined, [
  entity(ROLE, "role", { employer: "Acme", title: "Lead Engineer", start: "2020-08", end: "present" }),
  entity(OLD, "role", { employer: "Old Co", title: "Developer", start: "2010-01", end: "2012-03" }),
  claim("CLM-PROFILE-NAME-01", "Name is Ada Example.", ["Ada Example"], { type: "profile", role_tags: ["identity"] }),
  claim("CLM-PROFILE-LOCATION-01", "Lives in Berlin.", ["Berlin, Germany"], { type: "profile", role_tags: ["identity"] }),
  claim("CLM-PROFILE-RELOCATION-01", "Open to relocation.", ["Open to relocation"], {
    type: "profile",
    role_tags: ["identity"],
    visibility: "application_only",
  }),
  claim("CLM-PROFILE-EMAIL-01", "Email.", ["ada@example.com"], { type: "profile", role_tags: ["contact"], visibility: "application_only" }),
  claim("CLM-PROFILE-ENGLISH-01", "English is fluent.", ["English — Fluent"], { type: "profile", role_tags: ["language"] }),
  claim("CLM-PROFILE-EDUCATION-01", "MSc.", ["MSc Computer Science"], { type: "profile", role_tags: ["education"] }),
  claim("CLM-ACME-TITLE-01", "Title is Lead Engineer.", ["Lead Engineer, Acme"], { links: [ROLE] }),
  claim("CLM-ACME-DATES-01", "From 2020.", ["August 2020–Present"], { links: [ROLE] }),
  claim("CLM-OLD-TITLE-01", "Title was Developer.", ["Developer"], { links: [OLD] }),
  claim("CLM-ACME-TEAM-01", "Leads 3 developers.", ["Lead 3 developers"], { links: [ROLE] }),
  claim("CLM-ACME-GO-01", "Wrote Go services.", ["Wrote Go services for payments"], { links: [ROLE], approved: "000000000000" }),
  claim("CLM-ACME-K8S-01", "Ran Kubernetes.", ["Ran Kubernetes clusters"], { links: [ROLE] }),
  claim("CLM-SKILL-GO-01", "Go is strong.", ["Go"], { type: "skill", role_tags: ["skill"] }),
  claim("CLM-SUMMARY-LEAD-01", "Lead engineer summary.", ["Lead engineer who ships"], { type: "profile" }),
  claim("CLM-APP-ACME-WHY-01", "Likes Acme.", ["I like Acme"], { type: "application", visibility: "application_only", role_tags: ["contact"] }),
  claim("CLM-PRIVATE-01", "Secret.", ["Secret"], { visibility: "private", links: [ROLE] }),
], []);

const fit: Fit = {
  id: "FIT-ACME-LEAD",
  job: "JOB-ACME-LEAD",
  checked: "2026-11-17",
  summary: "",
  lines: [
    { ref: "R1", verdict: "partial", claims: ["CLM-ACME-K8S-01"], reasoning: "" },
    { ref: "R2", verdict: "strong", claims: ["CLM-ACME-TEAM-01", "CLM-SUMMARY-LEAD-01", "CLM-SKILL-GO-01", "CLM-ACME-GO-01"], reasoning: "" },
    { ref: "R3", verdict: "gap", claims: ["CLM-ACME-K8S-01", "CLM-PRIVATE-01"], reasoning: "" },
    { ref: "R4", verdict: "strong", claims: ["CLM-PRIVATE-01", "CLM-GONE-01"], reasoning: "" },
  ],
};
const requirements = [
  { id: "R1", requirement: "Kubernetes", need: "nice" as const },
  { id: "R2", requirement: "Leading", need: "must" as const },
  { id: "R3", requirement: "Rust", need: "must" as const },
  { id: "R4", requirement: "Secret", need: "must" as const },
];

const draft = (relocation = false) => buildDraft({ bank, fit, requirements, relocation, today: "2026-11-17" });

describe("buildDraft", () => {
  test("cites only the fixed parts and the fit's eligible Claims, placed as Career Tracker does", () => {
    const d = draft();
    expect(d.header.map((l) => l.text)).toEqual(["Ada Example", "Berlin, Germany", "ada@example.com"]);
    expect(d.summary).toEqual([{ text: "Lead engineer who ships", claims: ["CLM-SUMMARY-LEAD-01"] }]);
    expect(d.skills).toEqual([{ text: "Go", claims: ["CLM-SKILL-GO-01"] }]);
    // Must-have lines first: R2's Claims before R1's.
    expect(d.roles).toEqual([
      {
        role: ROLE,
        heading: "Acme — Lead Engineer",
        dates: "August 2020–Present",
        claims: ["CLM-ACME-DATES-01", "CLM-ACME-TITLE-01"],
        bullets: [
          { text: "Lead 3 developers", claims: ["CLM-ACME-TEAM-01"] },
          { text: "Wrote Go services for payments", claims: ["CLM-ACME-GO-01"] },
          { text: "Ran Kubernetes clusters", claims: ["CLM-ACME-K8S-01"] },
        ],
      },
      { role: OLD, heading: "Old Co — Developer", dates: "January 2010–March 2012", claims: ["CLM-OLD-TITLE-01"], bullets: [] },
    ]);
    expect(d.education.map((l) => l.text)).toEqual(["MSc Computer Science"]);
    expect(d.languages.map((l) => l.text)).toEqual(["English — Fluent"]);
    const cited = draftClaims(d);
    expect(cited).not.toContain("CLM-PRIVATE-01");
    expect(cited).not.toContain("CLM-APP-ACME-WHY-01");
    expect(cited).not.toContain("CLM-PROFILE-RELOCATION-01");
    expect(cited.every((id) => allowedClaims(bank, fit, false).has(id))).toBe(true);
  });

  test("relocation prints only when asked", () => {
    expect(draft(true).header.map((l) => l.text)).toEqual(["Ada Example", "Berlin, Germany", "Open to relocation", "ada@example.com"]);
  });

  test("with no Summary Claim, the Summary leads with the first two bullets", () => {
    const noSummary: Fit = { ...fit, lines: fit.lines.map((l) => ({ ...l, claims: l.claims.filter((id) => id !== "CLM-SUMMARY-LEAD-01") })) };
    const d = buildDraft({ bank, fit: noSummary, requirements, today: "2026-11-17" });
    expect(d.summary.map((l) => l.claims[0])).toEqual(["CLM-ACME-TEAM-01", "CLM-ACME-GO-01"]);
  });
});

describe("draft file", () => {
  test("round-trips through cvs/CV-<job>.md with the cites in comments", () => {
    const dir = mkdtempSync(join(tmpdir(), "cvs-"));
    const d = draft();
    d.summary.push({ text: "A line of my own", claims: [] });
    const path = writeDraft(d, dir);
    expect(path).toBe(join(dir, "CV-ACME-LEAD.md"));
    const text = readFileSync(path, "utf8");
    expect(text).toContain("---\nid: CV-ACME-LEAD\nkind: cv\njob: JOB-ACME-LEAD\nfit: 2026-11-17\nrelocation: false\nrevision: 1\n");
    expect(text).toContain("# Ada Example <!-- CLM-PROFILE-NAME-01 -->\n");
    expect(text).toContain("### Acme — Lead Engineer <!-- ROLE-ACME-2020 CLM-ACME-DATES-01 CLM-ACME-TITLE-01 -->\nAugust 2020–Present\n\n- Lead 3 developers <!-- CLM-ACME-TEAM-01 -->\n");
    expect(text).toContain("\nA line of my own\n");
    expect(readDraft("JOB-ACME-LEAD", dir)).toEqual(d);
    expect(readDraft("JOB-NONE", dir)).toBeUndefined();
  });
});

describe("checkDraft", () => {
  test("refuses Claims outside the fit, warns on uncited lines and unapproved wordings, notes own wording", () => {
    const d: CvDraft = draft();
    d.summary[0] = { text: "Lead engineer who ships, fast", claims: ["CLM-SUMMARY-LEAD-01", "CLM-PRIVATE-01"] };
    d.skills.push({ text: "Rust", claims: [] });
    const issues = checkDraft(d, bank, allowedClaims(bank, fit, false));
    expect(issues.map((i) => [i.code, i.at])).toEqual([
      ["not-allowed", "summary.0"],
      ["edited", "summary.0"],
      ["no-claim", "skills.1"],
      ["wording-not-approved", `role.${ROLE}.1`],
    ]);
    expect(checkDraft(draft(), bank, allowedClaims(bank, fit, false)).map((i) => i.code)).toEqual(["wording-not-approved"]);
  });
});

describe("Claims beyond the fit", () => {
  // A re-run of the fit that drops K8S (cited by the draft) and picks nothing new.
  const refit: Fit = { ...fit, checked: "2026-12-01", lines: fit.lines.map((l) => ({ ...l, claims: l.claims.filter((id) => id !== "CLM-ACME-K8S-01") })) };

  test("a Claim the saved draft cites that a new fit dropped is kept with a warning, not refused", () => {
    const d = draft();
    const allowed = allowedClaims(bank, refit, false);
    expect(allowed.has("CLM-ACME-K8S-01")).toBe(false);
    const kept = keptClaims(d, bank, allowed);
    expect([...kept]).toEqual(["CLM-ACME-K8S-01"]);
    expect(checkDraft(d, bank, allowed).filter((i) => i.level === "error").map((i) => [i.code, i.claims])).toEqual([["not-allowed", ["CLM-ACME-K8S-01"]]]);
    const issues = checkDraft(d, bank, allowed, kept);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    expect(issues.find((i) => i.code === "not-in-fit")).toMatchObject({ level: "warning", at: `role.${ROLE}.2`, claims: ["CLM-ACME-K8S-01"] });
  });

  test("a hidden Claim is never kept", () => {
    const d = draft();
    d.roles[0]!.bullets.push({ text: "Secret", claims: ["CLM-PRIVATE-01"] });
    expect([...keptClaims(d, bank, allowedClaims(bank, fit, false))]).toEqual([]);
  });

  test("added Claims are placed when drafting and round-trip through the draft file", () => {
    const d = buildDraft({ bank, fit: refit, requirements, today: "2026-12-01", added: ["CLM-ACME-K8S-01"] });
    expect(d.added).toEqual(["CLM-ACME-K8S-01"]);
    expect(d.roles[0]!.bullets.map((b) => b.claims[0])).toContain("CLM-ACME-K8S-01");
    const dir = mkdtempSync(join(tmpdir(), "cvs-"));
    const text = readFileSync(writeDraft(d, dir), "utf8");
    expect(text).toContain("fit: 2026-12-01\nadded:\n  - CLM-ACME-K8S-01\nrelocation: false\n");
    expect(readDraft("JOB-ACME-LEAD", dir)).toEqual(d);
    // No added Claims: no field.
    expect(readFileSync(writeDraft(draft(), dir), "utf8")).not.toContain("added");
    expect(readDraft("JOB-ACME-LEAD", dir)!.added).toBeUndefined();
  });
});

describe("Projects and condensed earlier roles", () => {
  const withBoth = (): CvDraft => ({
    ...draft(),
    condensed: [OLD],
    projects: [{ name: "Route planner", dates: "2024–Present", bullets: [{ text: "Go", claims: ["CLM-SKILL-GO-01"] }] }],
  });

  test("round-trip through the draft file; the printed Markdown merges the condensed Roles into one line", () => {
    const dir = mkdtempSync(join(tmpdir(), "cvs-"));
    const d = withBoth();
    const text = readFileSync(writeDraft(d, dir), "utf8");
    expect(text).toContain("fit: 2026-11-17\ncondensed:\n  - ROLE-OLD-2010\nrelocation: false\n");
    expect(text).toContain("### Old Co — Developer <!-- ROLE-OLD-2010 CLM-OLD-TITLE-01 -->\nJanuary 2010–March 2012\n");
    expect(text).toContain("## Projects\n\n### Route planner\n2024–Present\n\n- Go <!-- CLM-SKILL-GO-01 -->\n\n## Education");
    expect(readDraft("JOB-ACME-LEAD", dir)).toEqual(d);
    expect(draftClaims(d)).toContain("CLM-SKILL-GO-01");

    const printed = draftToMarkdown(d, { printed: true });
    expect(printed).not.toContain("### Old Co");
    expect(printed).toContain("\n**Earlier roles:** Developer, Old Co (2010–2012) <!-- ROLE-OLD-2010 CLM-OLD-TITLE-01 -->\n\n## Projects");
    expect(earlierRolesText(d)).toBe("Developer, Old Co (2010–2012)");
  });

  test("condensed Roles must be the oldest run and have no lines", () => {
    const d = withBoth();
    expect(condensedProblem(d)).toBeUndefined();
    expect(condensedProblem({ ...d, condensed: [ROLE] })).toContain("A condensed Role prints no lines");
    expect(condensedProblem({ ...d, roles: d.roles.map((r) => ({ ...r, bullets: [] })), condensed: [ROLE] })).toContain("Only the oldest Roles");
    expect(condensedProblem({ ...d, condensed: ["ROLE-NOPE"] })).toContain("Not a Role of this draft");
  });

  test("a project line citing a Role's Claim is warned; its heading is reviewed against its lines' Claims", () => {
    const d = withBoth();
    d.projects![0]!.bullets.push({ text: "Lead 3 developers", claims: ["CLM-ACME-TEAM-01"] });
    const issues = checkDraft(d, bank, allowedClaims(bank, fit, false)).filter((i) => i.at.startsWith("project."));
    expect(issues.map((i) => [i.code, i.at])).toEqual([["project-role", "project.0.1"]]);
    const lines = reviewLines(d).filter((l) => l.section === "projects");
    expect(lines.map((l) => [l.at, l.text, l.claims])).toEqual([
      ["project.0", "Route planner (2024–Present)", ["CLM-SKILL-GO-01", "CLM-ACME-TEAM-01"]],
      ["project.0.0", "Go", ["CLM-SKILL-GO-01"]],
      ["project.0.1", "Lead 3 developers", ["CLM-ACME-TEAM-01"]],
    ]);
    // No cited Claim states 2024.
    expect(codeCheck(d, bank).filter((f) => f.at === "project.0").map((f) => f.code)).toEqual(["number"]);
  });
});
