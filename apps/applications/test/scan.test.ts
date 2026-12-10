import { existsSync, readFileSync, renameSync, rmSync, unlinkSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  cleanUrl,
  deriveAppliedDate,
  deriveStatus,
  keptCvDate,
  linkLabel,
  roleAndCompanyFromFilename,
  urlsInJobFile,
} from "../src/scan.ts";
import { upcomingEvents, unquote } from "../src/tracker.ts";
import { readJson, rowsById, scan, setFields, tempData, write } from "./helpers.ts";

describe("scan rules", () => {
  it("reads role and company from the file name", () => {
    expect(roleAndCompanyFromFilename("Principal Unity Developer at Northwind.md")).toEqual(["Principal Unity Developer", "Northwind"]);
    expect(roleAndCompanyFromFilename("Engineer.md")).toEqual(["Engineer", ""]);
  });

  it("derives status: applied gives submitted, sticky statuses stay", () => {
    expect(deriveStatus(true, "draft")).toBe("submitted");
    expect(deriveStatus(false, "submitted")).toBe("draft");
    for (const sticky of ["rejected", "interview", "withdrawn", "offer"]) {
      expect(deriveStatus(true, sticky)).toBe(sticky);
      expect(deriveStatus(false, sticky)).toBe(sticky);
    }
  });

  it("backfills the applied date only for applied rows", () => {
    expect(deriveAppliedDate(true, "", "2026-09-01")).toBe("2026-09-01");
    expect(deriveAppliedDate(true, "2026-08-15", "2026-09-01")).toBe("2026-08-15");
    expect(deriveAppliedDate(false, "", "2026-09-01")).toBe("");
  });

  it("keeps a stored CV date when the file date is later", () => {
    expect(keptCvDate("2026-09-01", "2026-10-07")).toBe("2026-09-01");
    expect(keptCvDate("2026-09-01", "2026-08-15")).toBe("2026-08-15");
    expect(keptCvDate("", "2026-10-07")).toBe("2026-10-07");
    expect(keptCvDate("2026-09-01", "")).toBe("2026-09-01");
  });

  it("labels and cleans posting links", () => {
    expect(linkLabel("https://www.linkedin.com/jobs/view/1/")).toBe("LinkedIn");
    expect(linkLabel("https://apply.careers.acme.example/jobs/1")).toBe("Acme careers");
    expect(cleanUrl("https://www.linkedin.com/jobs/view/123/?trk=x).")).toBe("https://www.linkedin.com/jobs/view/123/");
    expect(cleanUrl("https://acme.example/a?b=1&amp;c=%20d,")).toBe("https://acme.example/a?b=1&c= d");
  });

  it("finds links in a .docx job file and skips schema links", () => {
    const { apps } = tempData();
    const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/x">https://jobs.acme.example/42</w:document>';
    const body = deflateRawSync(Buffer.from(xml));
    const name = Buffer.from("word/document.xml");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(xml.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(xml.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(0, 42);
    const centralAt = local.length + name.length + body.length;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12);
    end.writeUInt32LE(centralAt, 16);
    const path = write(join(apps, "x.docx"), Buffer.concat([local, name, body, central, name, end]));
    expect(urlsInJobFile(path)).toEqual(["https://jobs.acme.example/42"]);
  });
});

describe("updateTracker", () => {
  it("makes one row per job file, with the link from the job file and no guessed CV", () => {
    const { apps } = tempData();
    write(join(apps, "acme/job/Staff Engineer at Acme.md"), "Staff Engineer\n\nhttps://careers.acme.example/jobs/1\n");
    write(join(apps, "acme/Ada_Example_Acme_CV.docx"), "cv");
    scan(apps);
    const row = rowsById(apps)["acme::staff-engineer"]!;
    expect(row.company).toBe("Acme");
    expect(row.link).toEqual({ label: "Acme careers", url: "https://careers.acme.example/jobs/1" });
    expect(row.file).toEqual({ kind: "job", path: "acme/job/Staff%20Engineer%20at%20Acme.md", label: "job" });
    expect(row.status).toBe("draft");
    expect(readJson(apps).version).toBe(2);
    const md = readFileSync(join(apps, "tracker.md"), "utf8");
    expect(md).toContain("| Acme | Staff Engineer | [Acme careers](https://careers.acme.example/jobs/1) |");
    expect(md).not.toContain("[CV]");
  });

  it("backfills the applied date and status on rescan", () => {
    const { apps } = tempData();
    write(join(apps, "acme/job/Staff Engineer at Acme.md"), "Staff Engineer\n");
    scan(apps);
    setFields(apps, "acme::staff-engineer", { applied: true });
    scan(apps, { date: "2026-09-01" });
    const row = rowsById(apps)["acme::staff-engineer"]!;
    expect(row.applied_date).toBe("2026-09-01");
    expect(row.status).toBe("submitted");
    expect(readFileSync(join(apps, "tracker.md"), "utf8")).toContain("| [X] | 2026-09-01 |");
  });

  it("encodes job file paths the same way as before", () => {
    const { apps } = tempData();
    const job = write(join(apps, "contoso-games/job/Senior Unity Developer (f-m-d) at Contoso Games.md"), "Senior Unity Developer (f/m/d)\nhttps://example.com/job\n");
    scan(apps);
    const path = readJson(apps).rows[0]!.file!.path;
    expect(path).toContain("%28f-m-d%29");
    expect(join(apps, unquote(path))).toBe(job);
  });

  it("keeps what the user set through every board move", () => {
    const { apps } = tempData();
    write(join(apps, "acme/job/Lead Engineer at Acme.md"), "Lead Engineer\n\nhttps://acme.example/job\n");
    scan(apps);
    const moves: Record<string, unknown>[] = [
      { applied: false, status: "draft", stage: "" },
      { applied: true, status: "submitted", stage: "" },
      {
        applied: true,
        status: "interview",
        stage: "technical_interview",
        stage_dates: { technical_interview: "2026-10-30" },
        next_event: { at: "2026-10-30", kind: "interview" },
      },
      { applied: true, status: "offer", stage: "offer", next_event: null },
      { applied: true, status: "rejected", stage: "final_round", cancel_reason: "no fit" },
      { applied: true, status: "withdrawn", stage: "", cancel_reason: "took another" },
    ];
    for (const move of moves) {
      setFields(apps, "acme::lead-engineer", move);
      scan(apps);
      const row = rowsById(apps)["acme::lead-engineer"]!;
      for (const [key, value] of Object.entries(move)) expect(row[key], key).toEqual(value);
    }
    expect(upcomingEvents(readJson(apps).rows, "2026-10-02")).toEqual([]);
  });

  it("keeps stage, attribution and claim fields, and loads rows without them", () => {
    const { apps } = tempData();
    write(join(apps, "acme/job/Staff Engineer at Acme.md"), "Staff Engineer\n");
    write(join(apps, "beta/job/Lead Engineer at Beta.md"), "Lead Engineer\n");
    writeFileSync(
      join(apps, "tracker.json"),
      JSON.stringify({
        version: 2,
        rows: [
          {
            company_slug: "acme",
            company: "Acme",
            role: "Staff Engineer",
            applied: true,
            applied_date: "2026-09-01",
            status: "submitted",
            stage: "recruiter_call",
            stage_dates: { recruiter_call: "2026-10-20" },
            cv_revision: "2",
            positioning: "POS-STAFF-TL",
            claim_ids: ["CLM-A-01", "CLM-B-01"],
            archetype: "unity",
            fit_score: 81,
            rubric_score: 6.5,
          },
          { company_slug: "beta", company: "Beta", role: "Lead Engineer", applied: true, applied_date: "2026-09-02", status: "submitted" },
        ],
      }),
    );
    scan(apps);
    scan(apps);
    const rows = rowsById(apps);
    expect(rows["acme::staff-engineer"]).toMatchObject({
      stage: "recruiter_call",
      stage_dates: { recruiter_call: "2026-10-20" },
      cv_revision: "2",
      positioning: "POS-STAFF-TL",
      claim_ids: ["CLM-A-01", "CLM-B-01"],
      archetype: "unity",
      fit_score: 81,
      rubric_score: 6.5,
    });
    expect(rows["beta::lead-engineer"]).toMatchObject({ claim_ids: [], stage: "", stage_dates: {} });
    expect(rows["beta::lead-engineer"]).not.toHaveProperty("archetype");
  });

  it("never attaches a CV by name, and keeps the one the user set", () => {
    const { apps } = tempData();
    for (const role of ["Data Analyst", "Backend Developer"]) write(join(apps, `acme/job/${role} at Acme.md`), `${role}\n`);
    write(join(apps, "acme/Ada_Example_Acme_Data_Analyst_CV.pdf"), "cv");
    write(join(apps, "acme/Ada_Example.Unrelated.CV.pdf"), "cv");
    scan(apps);
    expect(readJson(apps).rows.map((row) => row.file?.kind)).toEqual(["job", "job"]);
    const tracker = readJson(apps);
    for (const row of tracker.rows) row.cv_file = "acme/Ada_Example.Unrelated.CV.pdf";
    writeFileSync(join(apps, "tracker.json"), JSON.stringify(tracker));
    for (let i = 0; i < 2; i++) {
      scan(apps);
      const rows = readJson(apps).rows;
      expect(new Set(rows.map((row) => row.file?.path))).toEqual(new Set(["acme/Ada_Example.Unrelated.CV.pdf"]));
      expect(rows.every((row) => row.cv_file && row.cv_date)).toBe(true);
    }
  });

  it("warns about a cv_file that is gone and links the job instead", () => {
    const { apps } = tempData();
    write(join(apps, "acme/job/Engineer at Acme.md"), "Engineer\n");
    scan(apps);
    setFields(apps, "acme::engineer", { cv_file: "acme/gone.pdf", applied: true });
    const out = scan(apps);
    expect(out).toContain("WARNING: row acme::engineer: cv_file acme/gone.pdf is missing");
    expect(rowsById(apps)["acme::engineer"]!.file?.kind).toBe("job");
    expect(out).toContain("NO CV: 1 applied row(s) have no CV assigned");
  });
});

describe("rows whose job file is missing", () => {
  function twoCompanies() {
    const data = tempData();
    for (const [slug, company] of [["acme", "Acme"], ["beta", "Beta"]] as const) {
      write(join(data.apps, `${slug}/job/Engineer at ${company}.md`), `Engineer\n\nhttps://example.test/${slug}\n`);
    }
    scan(data.apps, { date: "2026-09-01" });
    return data;
  }

  it("a normal scan keeps the same rows and warns about nothing", () => {
    const { apps } = twoCompanies();
    const out = scan(apps);
    expect(Object.keys(rowsById(apps)).sort()).toEqual(["acme::engineer", "beta::engineer"]);
    expect(out).not.toContain("WARNING");
    expect(out).toContain("2 before, 2 after");
  });

  it("keeps a row with state, unchanged, and warns", () => {
    const { apps } = twoCompanies();
    setFields(apps, "beta::engineer", { applied: true, applied_date: "2026-09-01", cv_file: "beta/x.pdf", custom: "keep me" });
    rmSync(join(apps, "beta"), { recursive: true });
    const out = scan(apps);
    const rows = rowsById(apps);
    expect(rows["beta::engineer"]).toMatchObject({ missing_source: true, cv_file: "beta/x.pdf", custom: "keep me", applied: true });
    expect(rows["acme::engineer"]).not.toHaveProperty("missing_source");
    expect(out).toContain("WARNING: kept row beta::engineer");
    expect(out).toContain("2 before, 2 after");
    expect(readFileSync(join(apps, "tracker.md"), "utf8")).toContain("Beta");
    scan(apps);
    expect(rowsById(apps)).toHaveProperty("beta::engineer");
  });

  it("recovers the row when the folder comes back", () => {
    const { root, apps } = twoCompanies();
    setFields(apps, "beta::engineer", { applied: true, applied_date: "2026-09-01" });
    renameSync(join(apps, "beta"), join(root, "beta-away"));
    scan(apps);
    renameSync(join(root, "beta-away"), join(apps, "beta"));
    const out = scan(apps);
    const row = rowsById(apps)["beta::engineer"]!;
    expect(row).not.toHaveProperty("missing_source");
    expect(row.applied).toBe(true);
    expect(out).not.toContain("WARNING");
  });

  it("prune drops a plain row but protects a row with state", () => {
    const { apps } = twoCompanies();
    setFields(apps, "beta::engineer", { status: "submitted", applied: true });
    rmSync(join(apps, "acme"), { recursive: true });
    rmSync(join(apps, "beta"), { recursive: true });
    const out = scan(apps, { prune: true });
    expect(Object.keys(rowsById(apps))).toEqual(["beta::engineer"]);
    expect(out).toContain("WARNING: dropping row acme::engineer");
    expect(out).toContain("WARNING: kept row beta::engineer");
    expect(out).toContain("--prune-with-state");
  });

  it("prune with state drops a row with state", () => {
    const { apps } = twoCompanies();
    setFields(apps, "beta::engineer", { stage: "recruiter_call" });
    rmSync(join(apps, "beta"), { recursive: true });
    const out = scan(apps, { prune: true, pruneWithState: true });
    expect(Object.keys(rowsById(apps))).toEqual(["acme::engineer"]);
    expect(out).toContain("WARNING: dropping row beta::engineer");
  });

  it("without prune nothing is dropped, also when job/ is empty", () => {
    const { apps } = twoCompanies();
    for (const name of readdirSync(join(apps, "acme/job"))) unlinkSync(join(apps, "acme/job", name));
    const out = scan(apps);
    expect(Object.keys(rowsById(apps)).sort()).toEqual(["acme::engineer", "beta::engineer"]);
    expect(out).toContain("no job file under applications/acme/job");
    expect(existsSync(join(apps, "tracker.md"))).toBe(true);
  });
});
