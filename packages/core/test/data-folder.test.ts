import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applicationsFolder, cvLettersFolder, cvsFolder, DATA_FOLDERS, dataFolder, dataRootOf, findDataRoot } from "../src/index.ts";

describe("dataFolder", () => {
  it("names every top folder of the data folder", () => {
    const d = dataFolder("/data");
    expect(d).toEqual({
      root: "/data",
      bank: "/data/bank",
      jobs: "/data/jobs",
      gaps: "/data/gaps",
      fits: "/data/fits",
      cvs: "/data/cvs",
      applications: "/data/applications",
      cvLetters: "/data/cv-letters",
      library: "/data/library",
    });
  });

  it("names the folders and files inside cvs/, applications/ and cv-letters/", () => {
    expect(cvsFolder("/data/cvs")).toEqual({ setups: "/data/cvs/setups", versions: "/data/cvs/versions" });
    expect(applicationsFolder("/data/applications")).toEqual({
      tracker: "/data/applications/tracker.json",
      trackerExport: "/data/applications/tracker.md",
      learnDecisions: "/data/applications/learn-decisions.toml",
    });
    expect(cvLettersFolder("/data/cv-letters")).toEqual({
      positioning: "/data/cv-letters/positioning",
      notes: "/data/cv-letters/notes",
      feedback: "/data/cv-letters/cv-feedback.md",
      generationPolicy: "/data/cv-letters/generation-policy.md",
    });
  });

  it("finds the data folder from one of its top folders", () => {
    expect(dataRootOf("/data/bank")).toBe("/data");
    expect(dataRootOf("/data/cvs/")).toBe("/data");
    expect(dataFolder(dataRootOf("/data/bank")).cvLetters).toBe("/data/cv-letters");
  });

  it("data init makes every top folder the apps write into, except bank/ (it has its own setup)", () => {
    expect([...DATA_FOLDERS]).toEqual(["applications", "cv-letters", "cvs", "fits", "gaps", "jobs", "library"]);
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
