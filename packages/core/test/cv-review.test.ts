import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { codeCheck, numbersIn, readReview, reviewLines, writeReview, type CvDraft, type CvReview } from "../src/index.ts";
import { v2 } from "../src/index.ts";

type F = Record<string, string | string[]>;
const entity = (id: string, kind: string, fields: F): v2.Entity => ({ id, kind, fields, body: "", file: `${kind}s/${id}.md`, text: "" });
const claim = (id: string, statement: string, wording: string[], extra: F = {}) =>
  entity(id, "claim", { type: "experience", statement, wording, visibility: "public_cv", role_tags: ["x"], ...extra });

const ROLE = "ROLE-ACME-2020";
const bank = new v2.BankV2("/bank", undefined, [
  entity(ROLE, "role", { employer: "Acme", title: "Lead Engineer", start: "2020-08", end: "present" }),
  claim("CLM-PROFILE-NAME-01", "Name.", ["Ada Example"], { role_tags: ["identity"] }),
  claim("CLM-PROFILE-EMAIL-01", "Email.", ["ada@example.com"], { role_tags: ["contact"], visibility: "application_only" }),
  claim("CLM-ACME-TITLE-01", "Title.", ["Lead Engineer"], { links: [ROLE] }),
  claim("CLM-ACME-TEAM-01", "Leads three developers.", ["Lead 3 developers"], { links: [ROLE] }),
  claim("CLM-ACME-CRASH-01", "Cut crashes from 2.56% to 0.22%.", ["Reduced crash rate from 2.56% to 0.22%"], { links: [ROLE] }),
  claim("CLM-ACME-AWS-01", "Uses AWS S3 and EC2.", ["AWS (S3, EC2)"], { links: [ROLE] }),
  claim("CLM-ACME-SECRET-01", "Mentee was promoted.", ["Mentee promoted"], { visibility: "interview_only", links: [ROLE] }),
], []);

const draft = (): CvDraft => ({
  id: "CV-ACME",
  job: "JOB-ACME",
  setup: "",
  headline: "",
  descriptor: "",
  fit: "2026-11-17",
  relocation: false,
  revision: 3,
  created: "2026-11-17",
  edited: "2026-11-17",
  header: [
    { text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] },
    { text: "ada@example.com", claims: ["CLM-PROFILE-EMAIL-01"] },
  ],
  summary: [{ text: "Leads a team of three", claims: ["CLM-ACME-TEAM-01"] }],
  skills: [{ text: "AWS (S3, EC2)", claims: ["CLM-ACME-AWS-01"] }],
  roles: [
    {
      role: ROLE,
      heading: "Acme — Lead Engineer",
      dates: "August 2020–Present",
      claims: ["CLM-ACME-TITLE-01"],
      bullets: [{ text: "Brought crashes down to 0.22%, from 2.56%", claims: ["CLM-ACME-CRASH-01"] }],
    },
  ],
  education: [],
  languages: [],
});
const all = new Set(["CLM-PROFILE-NAME-01", "CLM-PROFILE-EMAIL-01", "CLM-ACME-TITLE-01", "CLM-ACME-TEAM-01", "CLM-ACME-CRASH-01", "CLM-ACME-AWS-01"]);

describe("numbersIn", () => {
  test("reads standalone numbers, spelled-out ones as digits, and skips names like S3 or 3D", () => {
    expect(numbersIn("Reduced crashes from 2.56% to 0.22% for 20+ years, ~3 months, two engineers")).toEqual(["2.56", "0.22", "20", "3", "2"]);
    expect(numbersIn("AWS (S3, EC2), 3D, B1, X-Ray")).toEqual([]);
    expect(numbersIn("10,000 users")).toEqual(["10000"]);
  });
});

describe("codeCheck", () => {
  test("a faithful draft passes; wording is free", () => {
    expect(codeCheck(draft(), bank, all)).toEqual([]);
    expect(codeCheck(draft(), bank)).toEqual([]);
  });

  test("blocks each exact problem on its line", () => {
    const d = draft();
    d.summary.push({ text: "A line of my own", claims: [] });
    d.summary[0] = { text: "Leads a team of 5", claims: ["CLM-ACME-TEAM-01"] };
    d.skills[0]!.claims.push("CLM-ACME-SECRET-01", "CLM-TYPO-01", ROLE);
    d.roles[0]!.heading = "Acme — Principal Engineer";
    d.roles[0]!.dates = "2020–Present";
    const found = codeCheck(d, bank, all).map((f) => [f.code, f.at]);
    expect(found).toEqual([
      ["number", "summary.0"],
      ["no-claim", "summary.1"],
      ["unknown-id", "skills.0"],
      ["not-claim", "skills.0"],
      ["not-public", "skills.0"],
      ["role-heading", `role.${ROLE}`],
      ["role-dates", `role.${ROLE}`],
    ]);
  });

  test("blocks a Claim outside the fit only when there is a fit", () => {
    const fit = new Set([...all].filter((id) => id !== "CLM-ACME-AWS-01"));
    expect(codeCheck(draft(), bank, fit).map((f) => [f.code, f.at, f.claims])).toEqual([["not-in-fit", "skills.0", ["CLM-ACME-AWS-01"]]]);
  });

  test("a heading naming no Role blocks", () => {
    const d = draft();
    d.roles[0]!.role = "ROLE-NONE";
    expect(codeCheck(d, bank, all).map((f) => f.code)).toEqual(["role-heading"]);
  });
});

describe("review file", () => {
  test("lists every printed line but headings, and round-trips the review through cvs/REVIEW-<job>.md", () => {
    expect(reviewLines(draft()).map((l) => l.at)).toEqual(["header.0", "header.1", "summary.0", "skills.0", `role.${ROLE}.0`]);
    const dir = mkdtempSync(join(tmpdir(), "review-"));
    const review: CvReview = {
      id: "REVIEW-ACME",
      cv: "CV-ACME",
      revision: 3,
      checked: "2026-11-17",
      result: "blocked",
      code: [{ code: "number", at: "summary.0", message: 'No cited Claim states "5".' }],
      judge: [{ at: `role.${ROLE}.0`, text: "Led | the crash work", reason: "Adds 'led'." }],
      judged: 2,
      model: "claude-sonnet-5-5",
    };
    const path = writeReview(review, dir);
    expect(path).toBe(join(dir, "REVIEW-ACME.md"));
    expect(readFileSync(path, "utf8")).toContain("## Faithfulness judge\n\n- `role.ROLE-ACME-2020.0` \"Led | the crash work\": Adds 'led'.");
    expect(readReview("JOB-ACME", dir)).toEqual(review);
    expect(readReview("JOB-NONE", dir)).toBeUndefined();
  });
});
