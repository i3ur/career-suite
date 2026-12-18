import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { bankDir, evidenceText, loadGapBank, renderBank } from "../src/bank.ts";

const SAMPLE = fileURLToPath(new URL("../../../packages/core/test/fixtures/sample-bank-v2", import.meta.url));

describe("loadGapBank", () => {
  const bank = loadGapBank(SAMPLE);

  test("keeps only public_cv Claims", () => {
    expect(bank.claims.map((c) => c.id).sort()).toEqual(["CLM-ACME-API-01", "CLM-ACME-TITLE-01", "CLM-SKILL-GO-01"]);
  });

  test("gives each Claim its Role and lists only Roles in use", () => {
    expect(bank.claims.every((c) => c.role === "ROLE-ACME-2020")).toBe(true);
    expect(bank.roles.map((r) => r.id)).toEqual(["ROLE-ACME-2020"]);
    expect(bank.roles[0]!.end).toBe("present");
  });

  test("renders roles and claims for the model", () => {
    const text = renderBank(bank);
    expect(text).toMatch(/<roles>\n\[ROLE-ACME-2020\] .+ to present\n<\/roles>/);
    expect(text).toContain("[CLM-ACME-API-01] ");
    expect(text).toContain("| role: ROLE-ACME-2020");
    expect(text).not.toContain("CLM-APP-GLOBEX-MOTIVATION-01");
  });
});

test("evidence text is the first wording, else the statement", () => {
  expect(evidenceText({ id: "CLM-A-01", statement: "fact", wording: ["Printed", "Other"] })).toBe("Printed");
  expect(evidenceText({ id: "CLM-A-01", statement: "fact", wording: [] })).toBe("fact");
});

test("bankDir: reject conflicting BANK_PATH, else the data folder's bank/", () => {
  expect(() => bankDir({ CAREER_DATA: "/a", BANK_PATH: "/b" })).toThrow(/Conflicting/);
  expect(bankDir({ CAREER_DATA: "/data" })).toBe("/data/bank");
});
