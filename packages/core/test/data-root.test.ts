import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DataRootError, resolveBankDir, resolveDataRoot } from "../src/index.ts";

describe("resolveDataRoot", () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "suite-"));

  it("prefers CAREER_DATA and expands ~", () => {
    expect(resolveDataRoot({ env: { CAREER_DATA: "~/work/career-data" }, repoRoot })).toBe(join(homedir(), "work/career-data"));
  });

  it("falls back to the .career-data file, relative to the repo root", () => {
    const root = mkdtempSync(join(tmpdir(), "suite-"));
    writeFileSync(join(root, ".career-data"), "../data\n");
    expect(resolveDataRoot({ env: {}, repoRoot: root })).toBe(join(root, "..", "data"));
    expect(resolveBankDir({ env: {}, repoRoot: root })).toBe(join(root, "..", "data", "bank"));
  });

  it("explains how to set it when neither is there", () => {
    expect(() => resolveDataRoot({ env: {}, repoRoot })).toThrow(DataRootError);
  });
});
