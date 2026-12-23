import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readHistory } from "../src/history.ts";
import { clearCv, listCvs, missingCvs, setCv } from "../src/cv-link.ts";
import { cvCandidates, rowNeedsCv, TrackerError } from "../src/tracker.ts";
import { rowsById, scan, setFields, tempData, write } from "./helpers.ts";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.ts");
const ROW = "acme::staff-engineer";
const quiet = () => {};

function makeApps() {
  const data = tempData();
  write(join(data.apps, "acme/job/Staff Engineer at Acme.md"), "Staff Engineer\n\nhttps://acme.example/1\n");
  write(join(data.apps, "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"), "cv");
  write(join(data.apps, "acme/Ada_Example_Acme_Staff_Engineer_CV.docx"), "cv");
  write(join(data.apps, "acme/Ada_Example_Acme_Letter.pdf"), "letter");
  write(join(data.apps, "acme/review.pdf"), "review");
  write(join(data.apps, "acme/notes.md"), "x");
  scan(data.apps, { date: "2026-09-01" });
  return data;
}

function cli(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], { encoding: "utf8" });
}

describe("rowNeedsCv", () => {
  it("is true for a row that went out with no CV", () => {
    const cv = { kind: "cv", path: "acme/a.pdf", label: "CV" };
    const job = { kind: "job", path: "acme/job/a.md", label: "job" };
    expect(rowNeedsCv({ status: "draft", applied: false, file: job })).toBe(false);
    expect(rowNeedsCv({ status: "expired", applied: false, file: job })).toBe(false);
    expect(rowNeedsCv({ status: "submitted", applied: false, file: job })).toBe(true);
    expect(rowNeedsCv({ status: "rejected", applied: false, file: null })).toBe(true);
    expect(rowNeedsCv({ status: "draft", applied: true, file: job })).toBe(true);
    expect(rowNeedsCv({ status: "interview", applied: true, file: cv })).toBe(false);
  });
});

describe("CV links", () => {
  it("lists CV files outside job/, without letters or review files", () => {
    const { apps } = makeApps();
    expect(cvCandidates(apps, "acme").sort()).toEqual([
      "acme/Ada_Example_Acme_Staff_Engineer_CV.docx",
      "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf",
    ]);
  });

  it("sets a CV by its number and marks the row applied", () => {
    const { apps } = makeApps();
    const listed = listCvs(apps, ROW);
    expect(listed.cv_file).toBeNull();
    const pick = listed.candidates.indexOf("acme/Ada_Example_Acme_Staff_Engineer_CV.pdf") + 1;
    setCv(apps, ROW, String(pick), { applied: true, appliedDate: "2026-09-03", log: quiet });
    const row = rowsById(apps)[ROW]!;
    expect(row.cv_file).toBe("acme/Ada_Example_Acme_Staff_Engineer_CV.pdf");
    expect(row.file?.kind).toBe("cv");
    expect([row.applied, row.applied_date, row.status]).toEqual([true, "2026-09-03", "submitted"]);
    expect(readFileSync(join(apps, "tracker.md"), "utf8")).toContain("[CV](acme/Ada_Example_Acme_Staff_Engineer_CV.pdf)");
  });

  it("refuses files outside applications/, files that are not a CV, and bad numbers", () => {
    const { root, apps } = makeApps();
    write(join(root, "other.pdf"), "x");
    for (const bad of ["../other.pdf", "acme/notes.md", "acme/missing.pdf", "9"]) {
      expect(() => setCv(apps, ROW, bad, { log: quiet }), bad).toThrow(TrackerError);
    }
    expect(rowsById(apps)[ROW]).not.toHaveProperty("cv_file");
  });

  it("lists applied rows without a CV, and clear takes the CV off", () => {
    const { apps } = makeApps();
    setFields(apps, ROW, { applied: true, status: "submitted" });
    expect(missingCvs(apps).map((row) => row.id)).toEqual([ROW]);
    setCv(apps, ROW, "acme/Ada_Example_Acme_Staff_Engineer_CV.docx", { log: quiet });
    expect(missingCvs(apps)).toEqual([]);
    clearCv(apps, ROW, { log: quiet });
    expect(rowsById(apps)[ROW]!.file?.kind).toBe("job");
  });

  it("records only actual CV and application changes across CLI processes", () => {
    const { apps } = makeApps();
    const run = (...args: string[]) => cli(...args, "--applications", apps).status;
    const pdf = "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf";
    const doc = pdf.replace(".pdf", ".docx");
    expect(run("cv", "set", ROW, pdf, "--applied", "--date", "2026-03-01")).toBe(0);
    expect(run("cv", "set", ROW, pdf, "--applied")).toBe(0);
    expect(run("cv", "set", ROW, "9")).toBe(1);
    expect(run("cv", "set", ROW, doc)).toBe(0);
    expect(run("cv", "clear", ROW)).toBe(0);
    expect(run("cv", "list", ROW)).toBe(0);
    expect(run("report")).toBe(0);
    expect(run("scan")).toBe(0);
    const events = readHistory(apps, ROW);
    expect(events).toHaveLength(3);
    expect(events.every(e => e.source === "cli")).toBe(true);
    const changes = events.flatMap(e => "changes" in e ? e.changes : []);
    expect(changes.filter(c => c.field === "cv_file").map(c => [c.from, c.to])).toEqual([["", pdf], [pdf, doc], [doc, ""]]);
    expect(changes.filter(c => c.field === "applied_date")).toMatchObject([{ to: "2026-03-01" }]);
    expect(rowsById(apps)[ROW]?.applied_date).toBe("2026-03-01");
  }, 15_000);

  it("the CLI prints one JSON document with --json, also for errors", () => {
    const { apps } = makeApps();
    const set = cli("cv", "--json", "set", ROW, "1", "--applied", "--applications", apps);
    expect(set.status).toBe(0);
    expect(JSON.parse(set.stdout)).toMatchObject({ id: ROW, applied: true });
    expect(set.stderr).toContain("Rows: 1 before, 1 after");
    const bad = cli("cv", "set", ROW, "9", "--json", "--applications", apps);
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout).error).toContain("no file 9");
    const unknown = cli("cv", "list", "nope::row", "--applications", apps);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain("unknown row nope::row");
  });

  it("the scan CLI refuses --prune-with-state alone", () => {
    const { apps } = makeApps();
    const result = cli("scan", "--prune-with-state", "--applications", apps);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--prune-with-state needs --prune");
    writeFileSync(join(apps, "unused"), "");
  });
});
