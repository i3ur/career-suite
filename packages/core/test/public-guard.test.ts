import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addedLines,
  contactPieces,
  loadGuardTerms,
  namePieces,
  parseGuardFile,
  scanIdentity,
  scanMessage,
  scanStaged,
  termPattern,
} from "../src/public-guard.ts";

const FIXTURE = join(import.meta.dirname, "fixtures", "sample-bank-v2");

function claim(id: string, tag: string, wording: string): string {
  return `---
id: ${id}
kind: claim
type: profile
statement: ${wording}
wording:
  - "${wording}"
visibility: application_only
evidence:
  - "source: guard-test"
role_tags:
  - staff_tl
  - ${tag}
---
`;
}

/** A data folder with the sample bank, an identity and a contact Claim, and a guard file. */
function dataFolder(guard?: string): string {
  const root = mkdtempSync(join(tmpdir(), "guard-data-"));
  cpSync(FIXTURE, join(root, "bank"), { recursive: true });
  writeFileSync(join(root, "bank", "claims", "CLM-PROFILE-NAME-01.md"), claim("CLM-PROFILE-NAME-01", "identity", "Ada Lovelace"));
  writeFileSync(join(root, "bank", "claims", "CLM-PROFILE-LOCATION-01.md"), claim("CLM-PROFILE-LOCATION-01", "identity", "Lives in London."));
  writeFileSync(
    join(root, "bank", "claims", "CLM-ID-CONTACT-01.md"),
    claim("CLM-ID-CONTACT-01", "contact", "Email ada.lovelace@mailbox.test, phone +44 20 7946 0000. LinkedIn profile is linkedin.com/in/ada-lovelace-1815."),
  );
  if (guard !== undefined) writeFileSync(join(root, "public-guard.txt"), guard);
  return root;
}

// Built from parts, so this file does not trip the guard it tests.
const SECRET = ["sk", "ant", "api03-abcdefghijklmnopqrstuvwxyz"].join("-");
const HOME = ["", "Users", "adal", "work", "career-data"].join("/");
const REAL_EMAIL = ["ada", "mailbox.org"].join("@");
const WORK_EMAIL = ["ada", "work.org"].join("@");

const diff = (file: string, ...lines: string[]) =>
  [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join("\n");

describe("public guard", () => {
  it("takes terms from the bank and the guard file, and lets `!term` allow one", () => {
    const { terms, source } = loadGuardTerms({ dataRoot: dataFolder("Globex Corp\nUnity # the engine, also an employer\n!Acme\n") });
    expect(terms).toEqual(expect.arrayContaining(["Ada Lovelace", "Lovelace", "ada.lovelace@mailbox.test", "+44 20 7946 0000", "linkedin.com/in/ada-lovelace-1815", "Globex Corp", "Unity"]));
    expect(terms).not.toContain("Acme");
    expect(terms).not.toEqual(expect.arrayContaining(["Lives", "Lives in London."]));
    expect(source).toMatch(/^bank \+ public-guard\.txt \(\d+ terms\)$/);
  });

  it("picks emails, links and phones from contact sentences, and names that look like names", () => {
    expect(contactPieces("Email address is ada@mail.test. LinkedIn profile is linkedin.com/in/ada-l.")).toEqual(["ada@mail.test", "linkedin.com/in/ada-l"]);
    expect(namePieces("Ada Lovelace")).toEqual(["Ada Lovelace", "Lovelace"]);
    expect(namePieces("German citizen.")).toEqual([]);
  });

  it("blocks a configured but missing data folder", () => {
    expect(() => loadGuardTerms({ dataRoot: join(tmpdir(), "no-such-guard-folder") })).toThrow(/blocked/);
  });

  it("matches a term as a word, across spaces, underscores and dots, any case", () => {
    const p = termPattern("Ada Lovelace");
    expect(p.test("CV of ada_lovelace.pdf")).toBe(true);
    expect(p.test("ADA LOVELACE")).toBe(true);
    expect(p.test("adalovelace")).toBe(false);
    expect(termPattern("Unity").test("Unityville")).toBe(false);
  });

  it("finds terms, secrets, private paths and real emails in added lines, with line numbers", () => {
    const terms = ["Ada Lovelace", "Globex Corp"];
    const findings = scanStaged({
      diff: diff(
        "src/a.ts",
        "const ok = 'ada@example.com';",
        "// worked at Globex Corp",
        `const key = '${SECRET}';`,
        `const path = '${HOME}';`,
        `const me = '${REAL_EMAIL}';`,
        "const fine = '/Users/me/jd.md';",
      ),
      files: ["src/a.ts"],
      terms,
    });
    expect(findings.map((f) => [f.line, f.rule])).toEqual([
      [2, "personal term (data folder)"],
      [3, "Anthropic key"],
      [4, "private path"],
      [5, "email address"],
    ]);
  });

  it("refuses data pointers, env files and documents outside fixtures, and names in file names", () => {
    const findings = scanStaged({
      diff: "",
      files: [".career-data", "apps/x/.env.local", "cvs/Ada_Lovelace_CV.pdf", "tools/cv-render/tests/fixtures/sample.docx"],
      terms: ["Ada Lovelace"],
    });
    expect(findings.map((f) => [f.where, f.rule])).toEqual([
      [".career-data", "data folder pointer"],
      ["apps/x/.env.local", "env file"],
      ["cvs/Ada_Lovelace_CV.pdf", "document file (CV, letter, book?)"],
      ["cvs/Ada_Lovelace_CV.pdf", "personal term (data folder) in file name"],
    ]);
  });

  it("checks commit messages, skipping git's comment lines", () => {
    expect(scanMessage("Fix CV for Globex Corp\n# Please enter the commit message\n", ["Globex Corp"])).toEqual([
      { where: "commit message", line: 1, rule: "personal term (data folder)", match: "Globex Corp" },
    ]);
  });

  it("allows only no-reply identities and no personal names", () => {
    expect(scanIdentity("author", "i3ur <1+i3ur@users.noreply.github.com> 1700000000 +0100", ["Ada Lovelace"])).toEqual([]);
    expect(scanIdentity("author", "Claude <noreply@anthropic.com> 1700000000 +0000", [])).toEqual([]);
    expect(scanIdentity("author", `Ada Lovelace <${WORK_EMAIL}> 1700000000 +0100`, ["Ada Lovelace"]).map((f) => f.rule)).toEqual([
      "email not a no-reply address",
      "personal name",
    ]);
  });

  it("reads added lines and their numbers from a -U0 diff", () => {
    const text = "+++ b/a.md\n@@ -3,0 +4,2 @@\n+one\n+two\n+++ b/b.md\n@@ -1 +1 @@\n-old\n+new";
    expect(addedLines(text)).toEqual([
      { file: "a.md", line: 4, text: "one" },
      { file: "a.md", line: 5, text: "two" },
      { file: "b.md", line: 1, text: "new" },
    ]);
  });

  it("parses the guard file", () => {
    expect(parseGuardFile("# companies\nGlobex Corp\n  Initech  # applied 2026\n!Unity\n\n")).toEqual({ deny: ["Globex Corp", "Initech"], allow: ["Unity"] });
  });
});
