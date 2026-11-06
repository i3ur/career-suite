import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BankNotFoundError, readBank } from "../src/index.ts";

const SAMPLE = join(import.meta.dirname, "fixtures", "sample-bank");

describe("readBank", () => {
  const bank = readBank(SAMPLE);

  it("reads every record file except the archive, in Python's path order", () => {
    expect(bank.files).toEqual(["experience/acme-2020.md", "profile.md", "skills.md", "stories/acme/outage.md"]);
  });

  it("counts records per kind and notes", () => {
    expect(bank.counts()).toEqual({
      files: 4,
      records: 10,
      notes: 2,
      byKind: { Claim: 4, Story: 1, Role: 1, Guardrail: 1, Positioning: 1, Backlog: 1, Situation: 1 },
    });
  });

  it("keeps repeated fields and strips values", () => {
    const record = bank.get("CLM-ACME-API-01")!;
    expect(record.fields.evidence).toEqual(["source: chatgpt-interviews-2026", "UCN-2026-01-02-acme-title"]);
    expect(record.file).toBe("experience/acme-2020.md");
    expect(record.line).toBe(28);
  });

  it("reads CRLF files and empty field values", () => {
    const record = bank.get("CLM-SKILL-GO-01")!;
    expect(record.fields.statement).toEqual(["Go in production."]);
    expect(record.fields.links).toEqual([""]);
  });

  it("keeps free text as the body, without the field bullets", () => {
    expect(bank.get("ROLE-ACME-2020")!.body).toBe("Compress unless relevant.\n\n### Scope notes");
    expect(bank.stories()[0]!.body).toBe(
      "**Situation.** Payments failed.\n\n**Action.** Rolled back.\n\n**Result.** Back in 20 minutes.",
    );
  });

  it("reads notes and reports headings that are not note ids", () => {
    expect(bank.notes.map((n) => n.id)).toEqual(["UCN-2026-01-02-acme-title", "UCN-2026-02-03-acme-api"]);
    const note = bank.note("UCN-2026-01-02-acme-title")!;
    expect(note.fields).toEqual({ date: ["2026-01-02"], title: ["Acme title"] });
    expect(note.body).toBe("User confirmed the title.\n- **not_a_field:** this bullet sits in the body");
    expect(bank.note("UCN-2026-02-03-acme-api")!.fields.supersedes).toEqual(["UCN-2026-01-02-acme-title"]);
    expect(bank.issues).toEqual([
      {
        file: "archive/sources/User_Confirmed_Notes.md",
        line: 13,
        message: 'heading "Not a note id" is not a UCN-<YYYY-MM-DD>-<slug> entry ID',
      },
    ]);
  });

  it("fails clearly when the folder is missing", () => {
    expect(() => readBank(join(SAMPLE, "nope"))).toThrow(BankNotFoundError);
  });

  it("reads a bank with no notes file", () => {
    const dir = mkdtempSync(join(tmpdir(), "bank-"));
    writeFileSync(join(dir, "a.md"), "## Claim: CLM-A-B-01\n- **statement:** x\n");
    const empty = readBank(dir);
    expect(empty.counts().records).toBe(1);
    expect(empty.notes).toEqual([]);
  });
});

describe("typed views and queries", () => {
  const bank = readBank(SAMPLE);

  it("reads a Claim", () => {
    const claim = bank.claims().find((c) => c.id === "CLM-ACME-API-01")!;
    expect(claim).toMatchObject({
      statement: "Built about 12 internal APIs.",
      approvedWording: "Built about 12 internal APIs",
      status: "imported",
      attribution: "major_contributor",
      visibility: "public_cv",
      roleTags: ["staff_tl", "solution_architecture"],
      links: ["ROLE-ACME-2020"],
      hedges: ["approximately"],
      guardrails: ['"never say all APIs"'],
      supersededBy: [],
    });
    expect(claim.asOf).toBeUndefined();
  });

  it("reads a Role, Story, Guardrail, Positioning, Backlog item and the Situation", () => {
    expect(bank.roles()[0]).toMatchObject({ employer: "Acme", officialTitle: "Software Engineer", start: "2020-03", end: "present" });
    expect(bank.stories()[0]).toMatchObject({ competencyTags: ["incident_response", "ownership"], visibility: "interview_only" });
    expect(bank.guardrails()[0]).toMatchObject({ scope: "CLM-ACME-TITLE-01" });
    expect(bank.positionings()[0]).toMatchObject({ isDefault: true, archetype: "unity-staff", prioritize: ["CLM-ACME-API-01", "CLM-ACME-TITLE-01"] });
    expect(bank.backlog()[0]).toMatchObject({ status: "open", priority: "high" });
    expect(bank.situation()).toMatchObject({ asOf: "2026-01-02", values: { employer: "Acme", notice: "one month" } });
  });

  it("lists eligible Claims: confirmed or imported, matching visibility", () => {
    expect(bank.eligibleClaims().map((c) => c.id)).toEqual(["CLM-ACME-TITLE-01", "CLM-ACME-API-01"]);
    expect(bank.eligibleClaims({ roleTag: "solution_architecture" }).map((c) => c.id)).toEqual(["CLM-ACME-API-01"]);
    expect(bank.eligibleClaims({ visibility: "application_only" })).toEqual([]);
  });

  it("follows links both ways", () => {
    expect(bank.linksFrom("STORY-ACME-OUTAGE")).toEqual(["ROLE-ACME-2020", "CLM-ACME-API-01"]);
    expect(bank.linksTo("CLM-ACME-API-01")).toEqual(["ROLE-ACME-2020", "POS-STAFF-TL", "STORY-ACME-OUTAGE"]);
  });
});
