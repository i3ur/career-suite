import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fitId, requirementDigest, v3, writeFit, writeJob, type Job } from "@career/core";
import { digest, evaluationBank } from "@career/gap-checker";
import { describe, expect, it } from "vitest";
import { backlogItems, postingDate, selectBacklog, type BacklogItem } from "../src/backlog.ts";
import { readTracker, type TrackerRow } from "../src/tracker.ts";
import { scan, setFields, tempData, write } from "./helpers.ts";

const BANK = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v3");
const DAY = "2026-10-10";

function files(root: string): Record<string, string> {
  return Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name), "utf8")]));
}

describe("backlog summary", () => {
  function setup() {
    const { root, apps, bank } = tempData();
    cpSync(BANK, bank, { recursive: true });
    const jd = (role: string, facts: string, url = `https://jobs.acme.example/${role.split(" ")[0]!.toLowerCase()}`) =>
      write(join(apps, `acme/job/${role} at Acme.md`), `${role}\n\n${url}\n\n${facts}\n\n## Tasks\n\nPosted: 2020-01-01\n`);
    const check = (key: string, verdict: "strong" | "gap", options: { stale?: boolean; url?: string; title?: string } = {}) => {
      const job: Job = {
        id: `JOB-ACME-${key.toUpperCase()}`, title: options.title ?? key, company: "Acme", url: options.url ?? `https://jobs.acme.example/${key}`,
        saved: "2026-10-01", posting: `Posting ${key}`, requirements: [{ id: "R1", requirement: "Retries", need: "must" }],
      };
      writeJob(job, join(root, "jobs"));
      const evidence = digest(evaluationBank(v3.readBankV3(bank)).facts);
      writeFit({
        id: fitId(job.id), job: job.id, checked: "2026-10-02", summary: "Fine",
        input: { requirements: requirementDigest(job), evidence: options.stale ? "old" : evidence },
        lines: [{ ref: "R1", verdict, claims: [], citations: [], reasoning: "Because." }],
      }, join(root, "fits", "v3"));
    };
    const items = () => {
      scan(apps, { date: DAY });
      const before = files(root);
      const out = backlogItems({ applications: apps, bank }, readTracker(apps).rows, new Map(), DAY);
      expect(files(root)).toEqual(before);
      return Object.fromEntries(out.map((item) => [item.id.split("::")[1], item]));
    };
    return { apps, jd, check, items };
  }

  it("gives two roles at one company their own fit, date and location, and changes no files", () => {
    const { apps, jd, check, items } = setup();
    jd("Lead Engineer", "Location: Berlin\nPosted: 2026-10-05");
    jd("Data Engineer", "**Location:** Hamburg\nDate posted: 2 weeks ago");
    jd("Web Engineer", "Department: Shop");
    check("lead", "gap");
    check("data", "strong", { stale: true });
    scan(apps, { date: DAY });
    setFields(apps, "acme::web-engineer", { cv_date: "2026-10-09" });
    const all = items();
    expect(all["lead-engineer"]).toMatchObject({ location: "Berlin", posted: "2026-10-05", fit: { status: "current", share: 0, text: "0 of 1 must-haves strong" } });
    expect(all["data-engineer"]).toMatchObject({ location: "Hamburg", posted: null, fit: { status: "stale", checked: "2026-10-02" } });
    expect(all["web-engineer"]).toMatchObject({ location: "", posted: null, fit: { status: "missing" }, cv_date: "2026-10-09" });
    expect(all["lead-engineer"]!.availability).toEqual({ status: "unchecked" });
  });

  it("gives a shared careers link's job only to the role with its title", () => {
    const { jd, check, items } = setup();
    const url = "https://acme.example/careers";
    jd("Lead Engineer", "", url);
    jd("Data Engineer", "", url);
    check("lead", "strong", { url, title: "Lead Engineer" });
    const all = items();
    expect(all["lead-engineer"]!.fit.status).toBe("current");
    expect(all["data-engineer"]!.fit).toEqual({ status: "missing", why: "several saved jobs or roles match" });
  });

  it("takes only one full, past date from the fact lines as the posting date", () => {
    expect(postingDate("Lead\n\n- **Published:** 2026-10-01T08:00:00Z\n", DAY)).toBe("2026-10-01");
    for (const facts of ["Posted: 01/10/2026", "Posted: 2026-02-30", "Posted: 2026-10-11", "Updated: 2026-10-01", "Posted by: Ada Example",
      "Posted: 2026-10-01\nPublished: 2026-10-02", "Posted: 3 days before 2026-10-04", "## Posted: 2026-10-01"]) {
      expect(postingDate(`Lead\n\n${facts}\n`, DAY), facts).toBeNull();
    }
  });
});

describe("backlog order", () => {
  const item = (id: string, fields: Partial<BacklogItem> = {}): BacklogItem => ({
    id, company: id, starred: false, cv_date: "", location: "", posted: null, fit: { status: "missing" }, availability: { status: "unchecked" }, ...fields,
  });
  const ITEMS = [
    item("none", { starred: true, location: "Berlin, Germany" }),
    item("stale", { fit: { status: "stale", checked: "2026-10-01" }, posted: "2026-10-01", cv_date: "2026-10-09" }),
    item("low", { fit: { status: "current", share: 0.2, text: "1 of 5 must-haves strong", checked: "2026-10-02" }, posted: "2026-09-01", location: "Remote, Berlin" }),
    item("high", { fit: { status: "current", share: 0.8, text: "4 of 5 must-haves strong", checked: "2026-10-02" }, availability: { status: "open", checked: "2026-10-09" } }),
  ];
  const ids = (filters: Parameters<typeof selectBacklog>[1]) => selectBacklog(ITEMS, filters).map(({ id }) => id);

  it("sorts current fits over stale ones and known dates over unknown ones, with a reason", () => {
    expect(ids({ sort: "fit" })).toEqual(["high", "low", "stale", "none"]);
    expect(ids({ sort: "posted" })).toEqual(["stale", "low", "none", "high"]);
    expect(ids({})).toEqual(["none", "stale", "high", "low"]);
    expect(selectBacklog(ITEMS, { sort: "fit" }).map(({ reason }) => reason)).toEqual([
      "Current Fit: 4 of 5 must-haves strong", "Current Fit: 1 of 5 must-haves strong", "Below current Fits: this Fit is out of date", "Below checked JDs: no Fit",
    ]);
  });

  it("combines filters and leaves the items as they were", () => {
    const before = structuredClone(ITEMS);
    expect(ids({ starred: true, sort: "fit" })).toEqual(["none"]);
    expect(ids({ location: " berlin " })).toEqual(["none", "low"]);
    expect(ids({ starred: true, location: "berlin", availability: "unchecked" })).toEqual(["none"]);
    expect(ids({ starred: true, availability: "open" })).toEqual([]);
    expect(() => ids({ sort: "salary" })).toThrow("Unknown backlog sort");
    expect(ITEMS).toEqual(before);
  });
});
