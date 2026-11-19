import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readBank, v2 } from "../src/index.ts";

const SAMPLE_V2 = join(import.meta.dirname, "fixtures", "sample-bank-v2");
const SAMPLE_V1 = join(import.meta.dirname, "fixtures", "sample-bank");
const TODAY = "2026-03-01";

function copySample(): string {
  const dir = join(mkdtempSync(join(tmpdir(), "bank-v2-")), "bank");
  cpSync(SAMPLE_V2, dir, { recursive: true });
  return dir;
}

function allFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? allFiles(path, `${prefix}${name}/`) : [`${prefix}${name}`];
  });
}

const codes = (issues: v2.CheckIssue[]) => [...new Set(issues.map((issue) => issue.code))].sort();

describe("Bank v2 reader", () => {
  const bank = v2.readBankV2(SAMPLE_V2);

  it("reads one entity per file from every kind's folder", () => {
    expect(bank.settings?.format).toBe("evidence-bank/2");
    expect(bank.counts()).toEqual({ claim: 4, role: 1, project: 1, story: 1, situation: 1, note: 2, question: 1, log: 1 });
    expect(bank.issues).toEqual([]);
  });

  it("gives typed Claims with every scalar as text", () => {
    const go = bank.claims().find((claim) => claim.id === "CLM-SKILL-GO-01")!;
    expect(go).toMatchObject({ type: "skill", level: "strong", wording: ["Go: backend services"], checked: "2026-02-03" });
    // The view's type comes from the Zod schema: a typo in a field name fails to compile.
    const level: "learning" | "working" | "strong" | "expert" | undefined = go.level;
    expect(level).toBe("strong");
    expect(bank.roles()[0]).toMatchObject({ id: "ROLE-ACME-2020", start: "2020-03", end: "present" });
  });

  it("has one eligibility query: every Claim in claims/ is confirmed, visibility filters", () => {
    expect(bank.eligibleClaims().map((claim) => claim.id)).toEqual(["CLM-ACME-API-01", "CLM-ACME-TITLE-01", "CLM-SKILL-GO-01"]);
    expect(bank.eligibleClaims({ visibility: "application_only" }).map((claim) => claim.id)).toEqual(["CLM-APP-GLOBEX-MOTIVATION-01"]);
    expect(bank.eligibleClaims({ roleTag: "go" }).map((claim) => claim.id)).toEqual(["CLM-SKILL-GO-01"]);
  });

  it("computes reverse links, so a Role's Claims are not listed twice", () => {
    expect(bank.linksTo("ROLE-ACME-2020")).toEqual(
      expect.arrayContaining(["CLM-ACME-API-01", "CLM-ACME-TITLE-01", "CLM-SKILL-GO-01", "PROJ-ACME-PAYMENTS", "STORY-ACME-OUTAGE"]),
    );
    expect(bank.linksFrom("PROJ-ACME-PAYMENTS")).toEqual(["ROLE-ACME-2020", "CLM-SKILL-GO-01"]);
  });

  it("refuses a format it does not support", () => {
    const dir = copySample();
    writeFileSync(join(dir, "bank.md"), "---\nformat: evidence-bank/3\n---\n");
    expect(() => v2.readBankV2(dir)).toThrow(v2.BankFormatError);
    expect(codes(v2.checkBank(dir, { today: TODAY }).issues)).toEqual(["format"]);
  });
});

describe("bank stats and show", () => {
  const bank = v2.readBankV2(SAMPLE_V2);

  it("stats counts entities by kind", () => {
    const stats = v2.bankStats(bank);
    expect(stats.entities).toBe(bank.entities.length);
    expect(stats.byKind.claim).toBe(readdirSync(join(SAMPLE_V2, "claims")).filter((f) => f.endsWith(".md")).length);
    expect(stats.byKind.claim).toBeGreaterThan(0);
    expect(Object.values(stats.byKind).reduce((a, b) => a + b, 0)).toBe(stats.entities);
  });

  it("show finds a Claim by id, with its file, fields and body", () => {
    const shown = v2.showEntity(bank, "CLM-SKILL-GO-01");
    expect(shown).toMatchObject({ id: "CLM-SKILL-GO-01", kind: "claim", file: "claims/CLM-SKILL-GO-01.md" });
    expect(shown?.fields).toHaveProperty("statement");
    expect(v2.showEntity(bank, "CLM-NOPE")).toBeUndefined();
  });
});

describe("Bank v2 writer", () => {
  it("reading then writing leaves every sample file unchanged", () => {
    for (const entity of v2.readBankV2(SAMPLE_V2).entities) {
      expect(v2.serializeEntity(entity), entity.file).toBe(entity.text);
    }
  });

  it("writes an entity to its kind's folder in canonical form", () => {
    const dir = copySample();
    const file = v2.writeEntity(dir, {
      id: "CLM-ACME-ONCALL-01",
      kind: "claim",
      fields: {
        statement: "Was on call for payments: 2024, true",
        evidence: ["UCN-2026-02-03-acme-api"],
        role_tags: ["staff_tl"],
        type: "experience",
        visibility: "private",
        wording: [],
        as_of: "2024",
      },
      body: "",
    });
    expect(file).toBe("claims/CLM-ACME-ONCALL-01.md");
    const text = readFileSync(join(dir, file), "utf8");
    expect(text).toBe(
      [
        "---",
        "id: CLM-ACME-ONCALL-01",
        "kind: claim",
        "type: experience",
        '"statement": "Was on call for payments: 2024, true"',
        "visibility: private",
        "role_tags:",
        "  - staff_tl",
        "evidence:",
        "  - UCN-2026-02-03-acme-api",
        "as_of: 2024",
        "---",
        "",
      ].join("\n").replace('"statement": ', "statement: "),
    );
    const again = v2.parseEntityFile(text);
    expect(again.fields.as_of).toBe("2024");
    expect(v2.serializeEntity(again)).toBe(text);
  });

  it("reports a file without frontmatter instead of failing", () => {
    const dir = copySample();
    writeFileSync(join(dir, "claims", "CLM-BROKEN-01.md"), "no frontmatter\n");
    const { issues } = v2.checkBank(dir, { today: TODAY });
    expect(issues).toContainEqual(expect.objectContaining({ level: "error", code: "parse", file: "claims/CLM-BROKEN-01.md" }));
  });
});

describe("bank check", () => {
  it("passes the sample bank with no errors or warnings", () => {
    expect(v2.checkBank(SAMPLE_V2, { today: TODAY }).issues).toEqual([]);
  });

  it("keeps the JSON Schema files in step with the Zod schemas (npm run schemas)", () => {
    for (const file of v2.jsonSchemaFiles()) {
      expect(readFileSync(join(v2.SCHEMA_DIR, file.name), "utf8"), file.name).toBe(file.text);
    }
    expect(readdirSync(v2.SCHEMA_DIR).sort()).toEqual(v2.jsonSchemaFiles().map((file) => file.name).sort());
  });

  it("keeps the enum lists in kinds.ts equal to the Zod schemas", () => {
    expect([...v2.VISIBILITIES]).toEqual(v2.VISIBILITY.options);
    expect([...v2.CLAIM_TYPES]).toEqual(v2.CLAIM_TYPE.options);
    expect([...v2.SKILL_LEVELS]).toEqual(v2.SKILL_LEVEL.options);
  });

  it("checks every entity against its kind's schema", () => {
    expect(v2.schemaNames()).toEqual(["bank", "claim", "log", "note", "positioning", "project", "question", "role", "situation", "story"]);
    expect(v2.validate("claim", { id: "CLM-X-01", kind: "claim", type: "experience", visibility: "public_cv", role_tags: ["staff_tl"], evidence: ["UCN-2026-01-02-x"], attribution: "sole" })).toEqual([
      "missing field statement",
      "unknown field attribution",
    ]);
    expect(v2.validate("role", { id: "ROLE-ACME", kind: "role", employer: "Acme", title: "Eng", start: "2020", end: "soon" })).toEqual([
      "id: must be a role id",
      "end: must be YYYY, YYYY-MM or YYYY-MM-DD",
    ]);
    expect(v2.validate("claim", { id: "CLM-X-01", kind: "claim", type: "job", statement: "x", visibility: "public_cv", role_tags: ["a", "a"], evidence: ["UCN-2026-01-02-x"] })).toEqual([
      "type: must be one of experience, skill, profile, application",
      "role_tags: must not repeat an item",
    ]);
  });

  it("finds what a schema can't: location, duplicates, links, notes, sources", () => {
    const dir = copySample();
    const claim = (id: string, extra: string) =>
      `---\nid: ${id}\nkind: claim\ntype: experience\nstatement: Fixed 3 bugs.\nvisibility: private\nrole_tags:\n  - staff_tl\n${extra}---\n`;
    writeFileSync(join(dir, "claims", "CLM-ACME-MOVED-01.md"), claim("CLM-ACME-OTHER-01", "evidence:\n  - UCN-2026-02-03-acme-api\n"));
    writeFileSync(join(dir, "stories", "CLM-ACME-TITLE-01.md"), claim("CLM-ACME-TITLE-01", "evidence:\n  - UCN-2026-02-03-acme-api\n"));
    writeFileSync(
      join(dir, "claims", "CLM-ACME-LINKS-01.md"),
      claim("CLM-ACME-LINKS-01", "links:\n  - ROLE-GONE-2020\nevidence:\n  - UCN-2026-09-09-missing\nsources:\n  - sources/missing.pdf\n"),
    );
    const { issues } = v2.checkBank(dir, { today: TODAY });
    expect(issues.filter((i) => i.level === "error").map((i) => `${i.code} ${i.file}`).sort()).toEqual([
      "duplicate-id stories/CLM-ACME-TITLE-01.md",
      "evidence claims/CLM-ACME-LINKS-01.md",
      "link claims/CLM-ACME-LINKS-01.md",
      "location claims/CLM-ACME-MOVED-01.md",
      "location stories/CLM-ACME-TITLE-01.md",
      "source claims/CLM-ACME-LINKS-01.md",
    ]);
  });

  it("warns on missing and unapproved wordings, and --strict makes them errors", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-ACME-API-01.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("  - Built about 12 internal APIs\n", "  - Led 15 internal APIs\n"));
    const title = join(dir, "claims", "CLM-ACME-TITLE-01.md");
    writeFileSync(title, readFileSync(title, "utf8").replace(/wording:\n  - .*\n/, "").replace(/approved: .*\n/, ""));
    const go = join(dir, "claims", "CLM-SKILL-GO-01.md");
    writeFileSync(go, readFileSync(go, "utf8").replace(/approved: .*\n/, ""));
    const { issues } = v2.checkBank(dir, { today: TODAY });
    expect(issues.map((i) => `${i.level} ${i.code} ${i.id}`).sort()).toEqual([
      "warning wording-changed CLM-ACME-API-01",
      "warning wording-changed CLM-SKILL-GO-01",
      "warning wording-missing CLM-ACME-TITLE-01",
    ]);
    expect(v2.checkBank(dir, { today: TODAY, strict: true }).issues.every((i) => i.level === "error")).toBe(true);
  });

  it("flags a statement edited after approval", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-ACME-API-01.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("statement: Built about 12 internal APIs.", "statement: Built about 15 internal APIs."));
    expect(codes(v2.checkBank(dir, { today: TODAY }).issues)).toEqual(["wording-changed"]);
  });

  it("does not flag only a non-strict code under --strict", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-ACME-API-01.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("type: experience\n", "").replace("visibility: public_cv\n", "visibility: public_cv\ntype: experience\n"));
    const { issues } = v2.checkBank(dir, { today: TODAY, strict: true });
    expect(issues.map((i) => `${i.level} ${i.code}`)).toEqual(["warning not-canonical"]);
  });

  it("warns on files not in canonical form, passed review dates and stale facts", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-SKILL-GO-01.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("level: strong\n", "").replace("type: skill\n", "type: skill\nlevel: strong\n"));
    const { issues } = v2.checkBank(dir, { today: "2027-03-01" });
    expect(issues.map((i) => `${i.code} ${i.id}`).sort()).toEqual([
      "not-canonical CLM-SKILL-GO-01",
      "stale CLM-ACME-API-01",
      "stale CLM-ACME-TITLE-01",
      "stale CLM-APP-GLOBEX-MOTIVATION-01",
      "stale CLM-SKILL-GO-01",
    ]);
  });
});

describe("wording approval", () => {
  it("hashes the statement and wordings, ignoring whitespace and wording order", () => {
    const stamp = v2.approvalHash("Built about 12 internal APIs.", ["Built 12 APIs", "Built about 12 internal APIs"]);
    expect(stamp).toMatch(/^[0-9a-f]{12}$/);
    expect(v2.approvalHash(" Built about  12 internal\nAPIs. ", ["Built about 12 internal APIs", "Built 12 APIs"])).toBe(stamp);
    expect(v2.approvalHash("Built about 12 internal APIs.", ["Built 13 APIs", "Built about 12 internal APIs"])).not.toBe(stamp);
    expect(v2.approvalHash("Built about 13 internal APIs.", ["Built 12 APIs", "Built about 12 internal APIs"])).not.toBe(stamp);
  });

  it("keeps the stamp valid when the YAML quoting or layout changes", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-ACME-API-01.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("  - Built about 12 internal APIs\n", "  - \"Built about 12 internal APIs\"\n"));
    expect(codes(v2.checkBank(dir, { today: TODAY }).issues)).toEqual(["not-canonical"]);
    const bank = v2.readBankV2(dir);
    const entity = bank.get("CLM-ACME-API-01")!;
    writeFileSync(path, v2.serializeEntity(entity));
    expect(v2.checkBank(dir, { today: TODAY }).issues).toEqual([]);
  });

  it("bank approve stamps the given Claims, or all with --all, and changes nothing else", () => {
    const dir = copySample();
    const path = join(dir, "claims", "CLM-ACME-API-01.md");
    const before = readFileSync(path, "utf8");
    writeFileSync(path, before.replace("  - Built about 12 internal APIs\n", "  - Built 12 internal APIs\n"));
    expect(v2.approveClaims(dir, { ids: ["CLM-ACME-API-01", "CLM-ACME-TITLE-01", "CLM-NOPE-01", "ROLE-ACME-2020"] })).toEqual({
      approved: ["CLM-ACME-API-01"],
      unchanged: ["CLM-ACME-TITLE-01"],
      refused: [
        { id: "CLM-NOPE-01", reason: "not found" },
        { id: "ROLE-ACME-2020", reason: "a role, not a Claim" },
      ],
    });
    const after = readFileSync(path, "utf8");
    expect(after.replace(/approved: .*\n/, "")).toBe(before.replace(/approved: .*\n/, "").replace("  - Built about 12 internal APIs\n", "  - Built 12 internal APIs\n"));
    expect(v2.checkBank(dir, { today: TODAY }).issues).toEqual([]);

    const title = join(dir, "claims", "CLM-ACME-TITLE-01.md");
    writeFileSync(title, readFileSync(title, "utf8").replace(/approved: .*\n/, ""));
    expect(v2.approveClaims(dir, { all: true }).approved).toEqual(["CLM-ACME-TITLE-01"]);
    expect(v2.checkBank(dir, { today: TODAY }).issues).toEqual([]);
  });

  it("refuses to stamp a Claim without wordings", () => {
    const dir = copySample();
    const title = join(dir, "claims", "CLM-ACME-TITLE-01.md");
    writeFileSync(title, readFileSync(title, "utf8").replace(/wording:\n  - .*\n/, "").replace(/approved: .*\n/, ""));
    expect(v2.approveClaims(dir, { ids: ["CLM-ACME-TITLE-01"] }).refused).toEqual([{ id: "CLM-ACME-TITLE-01", reason: "has no wordings to approve" }]);
  });
});

describe("convertBank", () => {
  it("converts today's sample bank into a v2 bank that passes bank check", () => {
    const out = join(mkdtempSync(join(tmpdir(), "convert-")), "out");
    const log = v2.convertBank(readBank(SAMPLE_V1), out, {
      backlog: { "BLG-ACME-CLOUD-01": "gap" },
      projects: [{ id: "PROJ-ACME-PAYMENTS", name: "Acme Payments", role: "ROLE-ACME-2020", claims: ["CLM-ACME-API-01"] }],
      roleNotes: { "ROLE-ACME-2020": "Compress unless relevant." },
      keepFileNotes: { "experience/acme-2020.md": "acme" },
    });
    expect(allFiles(out).sort()).toEqual([
      "bank/bank.md",
      "bank/claims/CLM-ACME-API-01.md",
      "bank/claims/CLM-ACME-TITLE-01.md",
      "bank/claims/CLM-SKILL-GO-01.md",
      "bank/notes/UCN-2026-01-02-acme-title.md",
      "bank/notes/UCN-2026-02-03-acme-api.md",
      "bank/projects/PROJ-ACME-PAYMENTS.md",
      "bank/roles/ROLE-ACME-2020.md",
      "bank/situation/SIT-CURRENT.md",
      "bank/sources/.gitkeep",
      "bank/stories/STORY-ACME-OUTAGE.md",
      "cv-letters/notes/acme.md",
      "cv-letters/positioning/POS-STAFF-TL.md",
      "to-gaps/BLG-ACME-CLOUD-01.md",
    ]);
    expect(log.claimsDeleted).toEqual([{ id: "CLM-ACME-OLD-01", supersededBy: "CLM-ACME-API-01" }]);
    expect(log.guardrailsDropped.map((g) => g.id)).toEqual(["GRD-ACME-NO-MGMT"]);
    expect(log.droppedClaimFields).toEqual({ attribution: 3, hedges: 1, guardrails: 1 });
    expect(log.problems).toEqual(["CLM-SKILL-GO-01: status unresolved converted as confirmed"]);

    const bank = v2.readBankV2(join(out, "bank"));
    const api = bank.claims().find((claim) => claim.id === "CLM-ACME-API-01")!;
    expect(api).toMatchObject({
      statement: "Built about 12 internal APIs.",
      wording: ["Built about 12 internal APIs"],
      role_tags: ["staff_tl", "solution_architecture"],
      links: ["ROLE-ACME-2020", "PROJ-ACME-PAYMENTS"],
      evidence: ["source: chatgpt-interviews-2026", "UCN-2026-01-02-acme-title"],
      checked: "2026-01-02",
    });
    expect(bank.get("ROLE-ACME-2020")!.fields).toEqual({
      employer: "Acme",
      title: "Software Engineer",
      start: "2020-03",
      end: "present",
      cv_note: "Compress unless relevant.",
    });
    const errors = v2.checkBank(join(out, "bank"), { today: TODAY }).issues.filter((i) => i.level === "error");
    expect(errors).toEqual([]);
    rmSync(out, { recursive: true });
  });

  it("refuses to write into a folder that is not empty", () => {
    const out = mkdtempSync(join(tmpdir(), "convert-"));
    writeFileSync(join(out, "x"), "");
    expect(() => v2.convertBank(readBank(SAMPLE_V1), out)).toThrow(/not empty/);
  });
});
