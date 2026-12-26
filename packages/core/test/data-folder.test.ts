import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applicationsFolder, DATA_FOLDERS, dataFolder, dataRootOf, findDataRoot, resultFolder } from "../src/index.ts";

describe("dataFolder", () => {
  it("names the top-level paths of the data folder", () => {
    const d = dataFolder("/data");
    expect(d).toEqual({
      root: "/data",
      models: "/data/models.toml",
      bank: "/data/bank",
      jobs: "/data/jobs",
      gaps: "/data/gaps",
      fits: "/data/fits",
      cvs: "/data/cvs",
      applications: "/data/applications",
      library: "/data/library",
    });
  });

  it("names the tracker files, and where checks and CVs that cite the bank go", () => {
    expect(resultFolder("/data/cvs")).toBe("/data/cvs/v3");
    expect(applicationsFolder("/data/applications")).toEqual({
      tracker: "/data/applications/tracker.json",
      trackerExport: "/data/applications/tracker.md",
    });
  });

  it("finds the data folder from one of its top folders", () => {
    expect(dataRootOf("/data/bank")).toBe("/data");
    expect(dataRootOf("/data/cvs/")).toBe("/data");
    expect(dataFolder(dataRootOf("/data/bank")).cvs).toBe("/data/cvs");
  });

  it("data init makes every top folder the apps write into, except bank/ (it has its own setup)", () => {
    expect([...DATA_FOLDERS]).toEqual(["applications", "cvs", "fits", "gaps", "jobs", "library"]);
  });
});

describe("findDataRoot", () => {
  it("is undefined, not an error, when no data folder is set", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "suite-"));
    expect(findDataRoot({ env: {}, repoRoot })).toBeUndefined();
  });

  it("finds it like resolveDataRoot when it is set", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "suite-"));
    writeFileSync(join(repoRoot, ".career-data"), "../data\n");
    expect(findDataRoot({ env: {}, repoRoot })).toBe(join(repoRoot, "..", "data"));
    expect(findDataRoot({ env: { CAREER_DATA: "/x" }, repoRoot })).toBe("/x");
  });
});
