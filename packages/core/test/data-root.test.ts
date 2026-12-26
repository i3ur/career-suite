import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { DATA_FOLDERS, DataInitError, DataRootError, dataStatus, initDataFolder, resolveBankDir, resolveDataRoot, SUITE_ROOT } from "../src/index.ts";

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

describe("dataStatus", () => {
  const SAMPLE = join(import.meta.dirname, "fixtures", "sample-bank");
  const suite = () => mkdtempSync(join(tmpdir(), "suite-"));
  const dataWith = (bank?: string) => {
    const data = mkdtempSync(join(tmpdir(), "data-"));
    if (bank) cpSync(bank, join(data, "bank"), { recursive: true });
    return data;
  };

  it("reports no-folder when neither CAREER_DATA nor .career-data is set", () => {
    expect(dataStatus({ env: {}, repoRoot: suite() })).toMatchObject({ state: "no-folder" });
  });

  it("reports folder-missing with the path and where it came from", () => {
    const root = suite();
    writeFileSync(join(root, ".career-data"), "../no-such-data\n");
    expect(dataStatus({ env: {}, repoRoot: root })).toMatchObject({
      state: "folder-missing",
      path: join(root, "..", "no-such-data"),
      source: ".career-data",
    });
  });

  it("reports no-bank for a folder without bank/bank.md", () => {
    const data = dataWith();
    expect(dataStatus({ env: { CAREER_DATA: data }, repoRoot: suite() })).toMatchObject({ state: "no-bank", path: data, source: "CAREER_DATA" });
    expect(dataStatus({ env: { CAREER_DATA: data }, repoRoot: suite() }).message).toContain("First intake required");
  });

  it.each([2, 9])("reports bad-bank for evidence-bank/%i, a format this code does not read", (version) => {
    const data = dataWith(SAMPLE);
    writeFileSync(join(data, "bank", "bank.md"), `---\nformat: evidence-bank/${version}\n---\n`);
    expect(dataStatus({ env: { CAREER_DATA: data }, repoRoot: suite() })).toMatchObject({ state: "bad-bank" });
  });

  it("reports ok for a bank it reads", () => {
    const data = dataWith(SAMPLE);
    expect(dataStatus({ env: { CAREER_DATA: data }, repoRoot: suite() })).toEqual({
      state: "ok",
      path: data,
      bankDir: join(data, "bank"),
      source: "CAREER_DATA",
      message: `bank evidence-bank/3 in ${data}`,
    });
  });
});

describe("initDataFolder", () => {
  const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "init-")));

  it("makes the app folders and a git repo, and leaves bank/ to first intake", () => {
    const dir = join(tmp(), "career-data");
    const result = initDataFolder(dir);
    expect(result).toMatchObject({ dir, gitInit: true });
    expect(existsSync(join(dir, ".git"))).toBe(true);
    for (const folder of DATA_FOLDERS) expect(existsSync(join(dir, folder, ".gitkeep"))).toBe(true);
    expect(existsSync(join(dir, "bank"))).toBe(false);
    expect(dataStatus({ env: { CAREER_DATA: dir }, repoRoot: tmp() }).state).toBe("no-bank");
  });

  it("fills an empty folder, and the top of an empty repo without a second git init", () => {
    expect(initDataFolder(tmp()).created).toContain("jobs/");
    const repo = tmp();
    execFileSync("git", ["init", "--quiet", repo]);
    writeFileSync(join(repo, ".DS_Store"), "");
    expect(initDataFolder(repo).gitInit).toBe(false);
  });

  it("refuses a folder that is not empty, and writes nothing", () => {
    const dir = tmp();
    mkdirSync(join(dir, "bank"));
    expect(() => initDataFolder(dir)).toThrow(/not empty \(bank\)/);
    expect(readdirSync(dir)).toEqual(["bank"]);
    expect(() => initDataFolder(dirname(dir))).toThrow(DataInitError);
  });

  it("refuses a folder inside another git repo, such as career-suite", () => {
    const repo = tmp();
    execFileSync("git", ["init", "--quiet", repo]);
    expect(() => initDataFolder(join(repo, "data"))).toThrow(/inside the git repo/);
    expect(() => initDataFolder(join(SUITE_ROOT, "data"))).toThrow(/inside the git repo/);
  });
});
