import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { saveJob, v2, writeJob } from "@career/core";
import { describe, expect, it } from "vitest";
import { packForRowId, PrepError, prepareRow } from "../src/prep.ts";
import { tempData, write } from "./helpers.ts";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.ts");
const ROW = "acme::lead-example";
const JD = "Lead Example\n\n## Requirements\n\n- Ship UNIQUE-BULLET-STL in production\n";

function setup() {
  const data = tempData({ withBank: true });
  v2.writeEntity(data.bank, {
    id: "CLM-OTHER-SECRET-01",
    kind: "claim",
    fields: {
      type: "application",
      statement: "Secret other company stl fact.",
      wording: ["Secret other company stl fact."],
      visibility: "application_only",
      role_tags: ["staff_tl", "other"],
      evidence: ["UCN-2026-01-01-fixture"],
    },
    body: "",
  });
  write(join(data.apps, "acme/job/Lead Example at Acme.md"), JD);
  writeTracker(data.apps);
  write(join(data.apps, "acme/accepted"), "kind: cv-accepted\nrevision: 0\ncv: latest/cv.pdf\n");
  return { ...data, paths: { applications: data.apps, bank: data.bank } };
}

function writeTracker(apps: string, link?: { label: string; url: string }) {
  const row = {
    id: ROW,
    company_slug: "acme",
    company: "Acme",
    role: "Lead Example",
    status: "interview",
    link: link ?? null,
    next_event: { at: "2026-10-11", kind: "interview" },
    file: { kind: "cv", path: "acme/latest/cv.pdf", label: "CV" },
  };
  writeFileSync(join(apps, "tracker.json"), JSON.stringify({ version: 2, rows: [row] }));
}

const packText = (root: string, packPath: string) => readFileSync(join(root, packPath), "utf8");

describe("interview prep pack", () => {
  it("cites eligible bank ids, quotes the JD and leaves the mapping unfilled", () => {
    const { root, paths, apps } = setup();
    const result = packForRowId(paths, ROW, "init");
    expect(result).toMatchObject({ created: true, pack_version: 1, pack_path: "applications/acme/interview-packs/lead-example/v1.md" });
    expect(result.prompt).toContain("interview-prep skill");
    expect(result.prompt).toContain(`npm run --silent applications:prep -- init --row-id ${ROW}`);
    const text = packText(root, result.pack_path);
    expect(text).toContain("CLM-EXAM-LEAD-01");
    expect(text).toContain("Drove delivery with a three-person team on the flagship title.");
    // application_only, but prioritized by the default positioning profile.
    expect(text).toContain("Played the company's live title.");
    expect(text).toContain("Stakeholder kickoff after shipping the world map.");
    expect(text).toContain("- [ ] Requirements / Ship UNIQUE-BULLET-STL in production — unfilled");
    expect(text).toContain("accepted_cv:** latest/cv.pdf");
    expect(text).toContain("positioning:** `POS-STAFF-TL`");
    expect(text).not.toContain("Led a three-person client team");
    // Another company's application_only Claim stays out.
    expect(text).not.toContain("Secret other company stl fact.");
    expect(readFileSync(join(apps, "acme/accepted"), "utf8")).toBe("kind: cv-accepted\nrevision: 0\ncv: latest/cv.pdf\n");
    const pointer = readFileSync(join(apps, "acme/interview-packs/lead-example/latest"), "utf8");
    expect(pointer).toContain("version: 1");
    expect(pointer).toContain("pack: v1.md");
  });

  it("uses the saved job's requirement list when there is one", () => {
    const { root, paths, apps } = setup();
    const { job } = saveJob({ title: "Lead Example", company: "Acme", posting: JD, saved: "2026-10-01" }, join(root, "jobs"));
    // A checked job: the requirement list job-reqs shows.
    writeJob(
      {
        ...job,
        requirements: [
          { id: "R1", requirement: "Ship in production", need: "must" },
          { id: "R2", requirement: "Lead a large team", need: "nice" },
        ],
      },
      join(root, "jobs"),
    );
    const text = packText(root, packForRowId(paths, ROW, "init").pack_path);
    expect(text).toContain(`From the saved job \`jobs/${job.id}.md\``);
    expect(text).toContain("### Must-have\n\n- Ship in production");
    expect(text).toContain("### Nice-to-have\n\n- Lead a large team");
    expect(text).not.toContain("UNIQUE-BULLET-STL");
    expect(text).toContain("Must-have / Ship in production — unfilled");
  });

  it("finds the saved job by the posting link too", () => {
    const { root, paths, apps } = setup();
    writeJob(
      {
        id: "JOB-ACME-LEAD",
        title: "Lead Example",
        company: "Acme",
        url: "https://jobs.acme.example/7",
        saved: "2026-10-01",
        posting: "some other text",
        requirements: [{ id: "R1", requirement: "LINKED-JOB-LINE", need: "must" }],
      },
      join(root, "jobs"),
    );
    writeTracker(apps, { label: "Acme careers", url: "https://jobs.acme.example/7" });
    expect(packText(root, packForRowId(paths, ROW, "init").pack_path)).toContain("LINKED-JOB-LINE");
  });

  it("prints the current situation", () => {
    const { root, paths, bank } = setup();
    v2.writeEntity(bank, {
      id: "SIT-CURRENT",
      kind: "situation",
      fields: {
        facts: { end_date: "2026-11-30", earliest_start: "2026-12-01" },
        visibility: "interview_only",
        evidence: ["UCN-2026-01-01-fixture"],
        as_of: "2026-10-14",
        review_after: "2026-12-01",
      },
      body: "",
    });
    const text = packText(root, packForRowId(paths, ROW, "init").pack_path);
    expect(text).toContain("## Current situation");
    expect(text).toContain("`SIT-CURRENT` as of 2026-10-14, review after 2026-12-01");
    expect(text).toContain("  - earliest_start: 2026-12-01");
  });

  it("a second init keeps the pack; newVersion writes the next one", () => {
    const { root, paths, apps } = setup();
    const first = packForRowId(paths, ROW, "init");
    writeFileSync(join(root, first.pack_path), "edited by the skill\n");
    const again = packForRowId(paths, ROW, "init");
    expect(again).toMatchObject({ created: false, pack_version: 1 });
    expect(readFileSync(join(root, first.pack_path), "utf8")).toBe("edited by the skill\n");
    const next = packForRowId(paths, ROW, "init", { newVersion: true });
    expect(next).toMatchObject({ created: true, pack_version: 2 });
    expect(readFileSync(join(root, first.pack_path), "utf8")).toBe("edited by the skill\n");
    expect(readFileSync(join(apps, "acme/interview-packs/lead-example/latest"), "utf8")).toContain("version: 2");
  });

  it("path and prompt write nothing", () => {
    const { paths, apps } = setup();
    const result = packForRowId(paths, ROW, "path");
    expect(result).toMatchObject({ exists: false, created: false, pack_version: 1 });
    expect(existsSync(join(apps, "acme/interview-packs"))).toBe(false);
  });

  it("quotes the Markdown file beside a PDF job file", () => {
    const { root, paths, apps } = setup();
    unlinkSync(join(apps, "acme/job/Lead Example at Acme.md"));
    write(join(apps, "acme/job/Lead Example at Acme.pdf"), "%PDF-1.1\n");
    write(join(apps, "acme/job/Lead Example (Gameplay) at Acme.md"), "Lead Example (Gameplay)\n\n## Requirements\n\n- SIBLING-MARKDOWN-REQUIREMENT\n");
    const text = packText(root, packForRowId(paths, ROW, "init").pack_path);
    expect(text).toContain("SIBLING-MARKDOWN-REQUIREMENT");
    expect(text).toContain("Lead Example at Acme.pdf");
  });

  it("an unknown row is code 1, an unreadable bank code 2", () => {
    const { root, paths } = setup();
    expect(() => packForRowId(paths, "acme::nope", "init")).toThrow(expect.objectContaining({ code: 1 }));
    expect(() => packForRowId({ ...paths, bank: join(root, "no-bank") }, ROW, "init")).toThrow(expect.objectContaining({ code: 2 }));
    expect(() => packForRowId(paths, "acme::nope", "init")).toThrow(PrepError);
    const unknown = spawnSync(process.execPath, ["--import", "tsx", CLI, "prep", "init", "--row-id", "acme::nope", "--applications", paths.applications, "--bank", paths.bank], { encoding: "utf8" });
    expect(unknown.status).toBe(1);
    const noBank = spawnSync(process.execPath, ["--import", "tsx", CLI, "prep", "init", "--row-id", ROW, "--applications", paths.applications, "--bank", join(root, "no-bank")], { encoding: "utf8" });
    expect(noBank.status).toBe(2);
  });

  it("prepare writes the pack and the request, then reopens the same pack", () => {
    const { root, paths, apps } = setup();
    const row = JSON.parse(readFileSync(join(apps, "tracker.json"), "utf8")).rows[0];
    const body = prepareRow(paths, row);
    expect(body.created).toBe(true);
    expect(body.pack_url).toBe("/files/acme/interview-packs/lead-example/v1.md");
    expect(readFileSync(join(root, body.request_path), "utf8")).toContain("interview-prep skill");
    const again = prepareRow(paths, row);
    expect(again.created).toBe(false);
    expect(again.pack_path).toBe(body.pack_path);
  });
});
