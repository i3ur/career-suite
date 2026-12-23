import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fitId, saveJob, v2, writeFit, writeJob } from "@career/core";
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

  it("shows only the Stories this company may see, and the current fit's gaps", () => {
    const { root, bank, row, show } = setup();
    const story = (id: string, visibility: string) => v2.writeEntity(bank, { id, kind: "story", fields: { summary: id, visibility, links: ["CLM-EXAM-LEAD-01"] }, body: "" });
    story("STORY-SECRET", "application_only");
    story("STORY-UNRELATED", "interview_only");
    const claim = v2.parseEntityFile(["---", "id: CLM-EXAM-LEAD-02", "kind: claim", "type: experience", "statement: Led the data team.", "visibility: public_cv",
      "links:", "  - STORY-SECRET", "evidence:", "  - UCN-2026-01-01-fixture", "---", ""].join("\n"));
    v2.writeEntity(bank, claim);
    const text = (r: TrackerRow) => JSON.stringify(show(r).material);
    expect(text(row("data"))).toContain("Stakeholder kickoff");
    expect(text(row("data"))).not.toMatch(/STORY-SECRET|STORY-UNRELATED/);
    expect(show(row("data")).material).toMatchObject({ gaps: [], gapsUnavailable: expect.stringContaining("no requirement list") });

    const { job } = saveJob({ title: "data", company: "Acme", posting: "data\n\n## Requirements\n\n- Led the data team", saved: "2026-10-01" }, join(root, "jobs"));
    const requirements = [{ id: "R1", requirement: "Lead", need: "must" as const }, { id: "R2", requirement: "Kubernetes", need: "must" as const }];
    writeJob({ ...job, requirements }, join(root, "jobs"));
    expect(show(row("data")).material).toMatchObject({ gapsUnavailable: expect.stringContaining("no fit check") });
    writeFit({
      id: fitId(job.id), job: job.id, checked: "2026-10-02", summary: "Fine",
      lines: [{ ref: "R1", verdict: "strong", claims: ["CLM-EXAM-LEAD-01"], reasoning: "Led." }, { ref: "R2", verdict: "gap", claims: [], reasoning: "Nothing shows it." }],
    }, join(root, "fits"));
    const { material } = show(row("data"));
    expect(material).toMatchObject({ gaps: [{ requirement: "Kubernetes", need: "must", status: "gap", reasoning: "Nothing shows it." }] });
    expect(material).not.toHaveProperty("gapsUnavailable");
    // The other role at Acme gets none of it.
    expect(text(row("lead"))).not.toContain("Kubernetes");
  });
});
