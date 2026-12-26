import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fitId, requirementDigest, saveJob, v3, writeFit, writeJob } from "@career/core";
import { digest, evaluationBank } from "@career/gap-checker";
import { describe, expect, it } from "vitest";
import { interviewMaterials } from "../src/interview.ts";
import { prepareRow } from "../src/prep.ts";
import type { TrackerRow } from "../src/tracker.ts";
import { tempData, write } from "./helpers.ts";

function setup() {
  const data = tempData({ withBank: true });
  const row = (key: string, fields: Partial<TrackerRow> = {}) => ({
    id: `acme::${key}`, company_slug: "acme", company: "Acme", role: key, status: "interview", applied: true, link: null, ...fields,
  }) as TrackerRow;
  for (const key of ["lead", "data"]) write(join(data.apps, `acme/job/${key} at Acme.md`), `${key}\n\n## Requirements\n\n- Led the ${key} team\n`);
  const paths = { applications: data.apps, bank: data.bank };
  return { ...data, paths, row, show: (r: TrackerRow) => interviewMaterials(paths, r) };
}

describe("interview materials", () => {
  it("keeps two applications at one company apart and writes nothing", () => {
    const { apps, paths, row, show } = setup();
    write(join(apps, "acme/lead.pdf"), "%PDF lead");
    const lead = row("lead", { cv_file: "acme/lead.pdf", next_event: { at: "2026-10-11" } });
    const data = row("data");
    expect(show(lead).pack).toEqual({ status: "none" });
    expect(existsSync(join(apps, "acme/interview-packs"))).toBe(false);
    expect(existsSync(join(apps, "acme/interview-prep-request.md"))).toBe(false);

    prepareRow(paths, lead);
    expect(show(lead)).toMatchObject({
      interview: "2026-10-11", jd: { status: "ready", name: "lead at Acme.md" }, cv: { status: "assigned", path: "acme/lead.pdf" },
      pack: { status: "ready", version: 1, url: "/files/acme/interview-packs/lead/v1.md" },
    });
    // One candidate is still not an assigned CV.
    expect(show(data)).toMatchObject({
      interview: null, jd: { name: "data at Acme.md" }, cv: { status: "unassigned", candidates: ["acme/lead.pdf"] }, pack: { status: "none" },
    });
  });

  it("reports each missing part without hiding the rest", () => {
    const { apps, bank, paths, row, show } = setup();
    const lead = row("lead", { cv_file: "acme/gone.pdf" });
    prepareRow(paths, lead);
    unlinkSync(join(apps, "acme/interview-packs/lead/v1.md"));
    unlinkSync(join(apps, "acme/job/lead at Acme.md"));
    expect(show(lead)).toMatchObject({
      jd: { status: "missing", folder: "applications/acme/job/" }, cv: { status: "missing", path: "acme/gone.pdf" },
      pack: { status: "missing", command: expect.stringContaining("--new-version") }, material: { status: "ready" },
    });
    writeFileSync(join(bank, "bank.md"), "broken");
    expect(show(row("data"))).toMatchObject({ jd: { status: "ready" }, material: { status: "unavailable" } });
  });

  it("shows the Stories and Gaps of this row's job, from its current fit check or from shared words", () => {
    const { root, apps, bank, row, show } = setup();
    write(join(apps, "acme/job/plain at Acme.md"), "plain\n\nNo list here.\n");
    expect(show(row("plain")).material).toMatchObject({ stories: [], gaps: [], gapsUnavailable: expect.stringContaining("no requirement list") });

    const posting = "data\n\n## Requirements\n\n- Led the data team";
    const saved = saveJob({ title: "data", company: "Acme", posting, saved: "2026-10-01" }, join(root, "jobs")).job;
    const job = { ...saved, requirements: [
      { id: "R1", requirement: "Prevent duplicate dispatches", need: "must" as const },
      { id: "R2", requirement: "Kubernetes", need: "must" as const },
    ] };
    writeJob(job, join(root, "jobs"));
    const unchecked = show(row("data")).material;
    expect(unchecked).toMatchObject({ note: expect.stringContaining("no fit check"), gaps: [{ requirement: "Kubernetes", need: "must", status: "no match" }] });
    expect(JSON.stringify(unchecked)).toContain("dispatched a parcel twice");

    writeFit({
      id: fitId(job.id), job: job.id, checked: "2026-10-02", summary: "Fine",
      input: { requirements: requirementDigest(job), evidence: digest(evaluationBank(v3.readBankV3(bank)).facts) },
      lines: [
        { ref: "R1", verdict: "strong", citations: [{ id: "RESPONSIBILITY-AUDIT" }], reasoning: "Owned the review." },
        { ref: "R2", verdict: "gap", citations: [], reasoning: "Nothing shows it." },
      ],
    }, join(root, "fits", "v3"));
    const { material } = show(row("data"));
    expect(material).toMatchObject({
      stories: [{ requirements: ["Prevent duplicate dispatches"] }],
      gaps: [{ requirement: "Kubernetes", need: "must", status: "gap", reasoning: "Nothing shows it." }],
    });
    expect(material).not.toHaveProperty("gapsUnavailable");
    expect(material).not.toHaveProperty("note");
    // The other role at Acme gets none of it.
    expect(JSON.stringify(show(row("lead")).material)).not.toContain("Kubernetes");

    writeJob({ ...job, requirements: job.requirements.slice(0, 1) }, join(root, "jobs"));
    expect(show(row("data")).material).toMatchObject({ note: expect.stringContaining("out of date") });
  });
});
