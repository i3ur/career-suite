import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { v2 } from "@career/core";
import { approveClaim, claimUsage, deleteClaim, editClaim, listClaims } from "../src/claims.ts";

const SAMPLE = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2");

/** A data folder in a temp dir: the sample bank under bank/, and a CV that cites a Claim. */
function dataFolder(): { root: string; bank: string } {
  const root = mkdtempSync(join(tmpdir(), "eb-"));
  const bank = join(root, "bank");
  cpSync(SAMPLE, bank, { recursive: true });
  mkdirSync(join(root, "cvs"));
  writeFileSync(join(root, "cvs", "CV-ACME.md"), "- Built APIs [CLM-ACME-API-01]\n- Not this one: CLM-ACME-API-012\n");
  return { root, bank };
}

const claim = (bank: string, id: string) => listClaims(bank).claims.find((c) => c.id === id)!;

describe("Claim browser", () => {
  test("lists every Claim with its links, evidence and what links to it", () => {
    const { bank } = dataFolder();
    const data = listClaims(bank);
    expect(data.claims.map((c) => c.id)).toEqual(["CLM-ACME-API-01", "CLM-ACME-TITLE-01", "CLM-APP-GLOBEX-MOTIVATION-01", "CLM-SKILL-GO-01"]);
    const api = data.claims[0]!;
    expect(api.approval).toBe("approved");
    expect(api.links).toEqual([
      { id: "ROLE-ACME-2020", field: "links" },
      { id: "PROJ-ACME-PAYMENTS", field: "links" },
    ]);
    expect(api.linkedFrom).toEqual(["STORY-ACME-OUTAGE"]);
    expect(claim(bank, "CLM-SKILL-GO-01").linkedFrom).toEqual(["PROJ-ACME-PAYMENTS"]);
    expect(data.entities["ROLE-ACME-2020"]?.label).toContain("Acme");
    expect(data.entities["STORY-ACME-OUTAGE"]?.body).toContain("Rolled back");
    expect(data.entities["UCN-2026-01-02-acme-title"]?.kind).toBe("note");
  });

  test("an edit writes the statement and wordings, and the Claim needs approval again", () => {
    const { bank } = dataFolder();
    const before = claim(bank, "CLM-ACME-API-01");
    const after = editClaim(bank, before.id, { revision: before.revision, statement: " Built about 12  internal APIs. ", wording: ["Built 12 APIs", " ", "Built about 12 internal APIs"] });
    expect(after.statement).toBe("Built about 12 internal APIs.");
    expect(after.wording).toEqual(["Built 12 APIs", "Built about 12 internal APIs"]);
    expect(after.approval).toBe("changed");
    const text = readFileSync(join(bank, after.file), "utf8");
    expect(text).toBe(v2.serializeEntity(v2.parseEntityFile(text)));
    expect(text).toContain("approved: e10145d759a0");

    const approved = approveClaim(bank, after.id, after.revision);
    expect(approved.approval).toBe("approved");
    expect(v2.checkBank(bank).issues.filter((issue) => issue.level === "error")).toEqual([]);
  });

  test("a write naming an old revision is refused", () => {
    const { bank } = dataFolder();
    const before = claim(bank, "CLM-ACME-API-01");
    editClaim(bank, before.id, { revision: before.revision, statement: "Built APIs.", wording: [] });
    expect(() => editClaim(bank, before.id, { revision: before.revision, statement: "Again.", wording: [] })).toThrow(/changed on disk/);
    expect(() => deleteClaim(bank, before.id, before.revision)).toThrow(/changed on disk/);
    expect(() => editClaim(bank, "CLM-NOPE-01", { revision: "x", statement: "x", wording: [] })).toThrow(/No Claim/);
  });

  test("an edit refuses an empty statement and a repeated wording", () => {
    const { bank } = dataFolder();
    const c = claim(bank, "CLM-ACME-API-01");
    expect(() => editClaim(bank, c.id, { revision: c.revision, statement: "  ", wording: [] })).toThrow(/empty/);
    expect(() => editClaim(bank, c.id, { revision: c.revision, statement: "x", wording: ["a", "a "] })).toThrow(/twice/);
  });

  test("deleting a Claim removes its file and every link to it, and the bank still checks", () => {
    const { bank } = dataFolder();
    const go = claim(bank, "CLM-SKILL-GO-01");
    const result = deleteClaim(bank, go.id, go.revision);
    expect(result.updated).toEqual(["projects/PROJ-ACME-PAYMENTS.md"]);
    expect(existsSync(join(bank, go.file))).toBe(false);
    expect(readFileSync(join(bank, "projects/PROJ-ACME-PAYMENTS.md"), "utf8")).not.toContain("stack");

    const api = claim(bank, "CLM-ACME-API-01");
    expect(deleteClaim(bank, api.id, api.revision).updated).toEqual(["stories/STORY-ACME-OUTAGE.md"]);
    expect(v2.checkBank(bank).issues.filter((issue) => issue.level === "error")).toEqual([]);
  });

  test("usage lists files outside the bank that mention the exact id", () => {
    const { root } = dataFolder();
    expect(claimUsage(root, "CLM-ACME-API-01").files).toEqual(["cvs/CV-ACME.md"]);
    expect(claimUsage(root, "CLM-ACME-TITLE-01").files).toEqual([]);
  });
});
