import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { checkCitations } from "../src/citations.ts";
import { checkSavedJob, formatJobs, guessTitle, refreshContext, saveJobPosting, setRequirements, showJob, type JobDeps } from "../src/jobs.ts";
import type { FixedRequirement } from "../src/report.ts";
import { readFit, readJob, writeJob } from "@career/core";
import { createGapServer } from "../src/server.ts";
import { GO_BANK as bank } from "./helpers.ts";

const POSTING = "Backend Engineer at Acme\n\nYou know Go, Kubernetes and Terraform and like small teams.";

const LINES = [
  { requirement: "Go", kind: "must", verdict: "strong", reasoning: "You used Go.", claimIds: ["E1"] },
  { requirement: "Kubernetes", kind: "must", verdict: "gap", reasoning: "No claim.", claimIds: [] },
  { requirement: "Terraform", kind: "nice", verdict: "partial", reasoning: "Invented cite drops to gap.", claimIds: ["E99"] },
] as const;

function deps(): JobDeps & { postings: string[]; fixed: (FixedRequirement[] | undefined)[] } {
  const root = mkdtempSync(join(tmpdir(), "gap-jobs-"));
  const postings: string[] = [];
  const fixed: (FixedRequirement[] | undefined)[] = [];
  return {
    postings,
    fixed,
    loadBank: () => bank,
    currentBank: () => bank,
    generate: async (b, posting, model, list) => {
      postings.push(posting);
      fixed.push(list);
      // Like the real model, a fresh read words the requirements differently; a fixed list keeps them.
      const lines = list
        ? list.map((f, i) => ({ ...LINES[i]!, requirement: f.requirement, kind: f.kind }))
        : LINES.map((l) => ({ ...l, requirement: `${l.requirement} (run ${postings.length})` }));
      return { ...checkCitations({ postingFound: true, summary: "Some fit.", fewRequirements: false, context: list ? [] : [...CONTEXT], requirements: lines.map((l) => ({ ...l, claimIds: [...l.claimIds] })) }, b), model };
    },
    fetchUrl: async (url) => ({ url: url.href, title: "Backend Engineer", text: POSTING, source: "json-ld" }),
    readFile: async (path) => ({ url: path, text: POSTING, source: "file" }),
    jobsDir: () => join(root, "jobs"),
    gapsDir: () => join(root, "gaps"),
    fitsDir: () => join(root, "fits"),
    readContext: async () => ({ postingFound: true, context: [...CONTEXT] }),
    today: () => "2026-11-17",
  };
}

const CONTEXT = [
  { item: "Run the API", kind: "duty" as const },
  { item: "Postgres", kind: "role-stack" as const },
  { item: "Rails", kind: "company-stack" as const },
  { item: "Recruiter call", kind: "interview" as const },
];

test("guessTitle: fetched title, else the first line", () => {
  expect(guessTitle("\n# Lead Engineer\nmore", undefined)).toBe("Lead Engineer");
  expect(guessTitle("Lead Engineer", " Page title ")).toBe("Page title");
});

describe("saved jobs", () => {
  test("save from a URL, then check it: gaps written from the saved text", async () => {
    const d = deps();
    const saved = await saveJobPosting({ posting: "https://jobs.example/42", company: "Acme" }, d);
    expect(saved).toMatchObject({ created: true, job: { id: "JOB-ACME-BACKEND-ENGINEER", url: "https://jobs.example/42" } });

    const result = await checkSavedJob({ job: saved.job.id }, d);
    expect(d.postings).toEqual([POSTING]);
    expect(result.gaps.written.map((g) => [g.id, g.verdict, g.requirement])).toEqual([
      ["GAP-ACME-BACKEND-ENGINEER-R2", "gap", "Kubernetes (run 1)"],
      ["GAP-ACME-BACKEND-ENGINEER-R3", "gap", "Terraform (run 1)"],
    ]);
    // The first check fixed the job's requirement list.
    expect(readJob(saved.job.id, d.jobsDir())?.requirements).toEqual([
      { id: "R1", requirement: "Go (run 1)", need: "must" },
      { id: "R2", requirement: "Kubernetes (run 1)", need: "must" },
      { id: "R3", requirement: "Terraform (run 1)", need: "nice" },
    ]);

    // ...and saved its context with it.
    expect(readJob(saved.job.id, d.jobsDir())).toMatchObject({ duties: ["Run the API"], roleStack: ["Postgres"], companyStack: ["Rails"], interview: ["Recruiter call"] });

    // The second check rates that list: same ids, nothing removed, the saved context returned.
    const again = await checkSavedJob({ job: saved.job.id }, d);
    expect(again.report.context).toEqual(CONTEXT);
    expect(d.fixed[1]?.map((f) => f.id)).toEqual(["R1", "R2", "R3"]);
    expect(again.gaps.written.map((g) => g.id)).toEqual(["GAP-ACME-BACKEND-ENGINEER-R2", "GAP-ACME-BACKEND-ENGINEER-R3"]);
    expect(again.gaps.removed).toEqual([]);
    expect(readdirSync(d.gapsDir())).toHaveLength(2);

    // The fit keeps every line, strong ones too; the invented cite is gone.
    expect(readFit(saved.job.id, d.fitsDir())).toEqual(again.fit);
    expect(again.fit.lines.map((l) => [l.ref, l.verdict, l.citations])).toEqual([
      ["R1", "strong", [{ id: "CONTRIBUTION-GO" }]],
      ["R2", "gap", []],
      ["R3", "gap", []],
    ]);
    expect(again.fit).toMatchObject({ id: "FIT-ACME-BACKEND-ENGINEER", checked: "2026-11-17", summary: "Some fit." });
  });

  test("a file path is saved without a URL", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "/tmp/posting.md" }, d);
    expect(job.url).toBeUndefined();
    expect(job.title).toBe("Backend Engineer at Acme");
  });

  test("a file keeps the link given with --url; a bad link is refused", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "/tmp/jd.md", url: "https://jobs.example/42", title: "Backend Engineer", company: "Acme" }, d);
    expect(job).toMatchObject({ id: "JOB-ACME-BACKEND-ENGINEER", url: "https://jobs.example/42" });
    await expect(saveJobPosting({ posting: "/tmp/jd.md", url: "jobs.example" }, deps())).rejects.toMatchObject({ status: 400 });
  });

  test.each([
    [{ job: "nope" }, 400],
    [{ job: "JOB-MISSING" }, 404],
    [{ job: "JOB-MISSING", model: "gpt" }, 400],
  ])("bad check request %#", async (request, status) => {
    await expect(checkSavedJob(request, deps())).rejects.toMatchObject({ status });
  });
});

describe("context", () => {
  test("refresh replaces an older job's one stack; requirements, fit and gaps stay", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "https://jobs.example/42", company: "Acme" }, d);
    await expect(refreshContext({ job: job.id }, d)).rejects.toMatchObject({ status: 409 });
    const { job: checked } = await checkSavedJob({ job: job.id }, d);
    const { roleStack: _r, companyStack: _c, interview: _i, ...rest } = checked;
    writeJob({ ...rest, stack: ["Postgres", "Rails"] }, d.jobsDir());
    // An older job keeps its mixed list until it is read again.
    expect((await checkSavedJob({ job: job.id }, d)).report.context).toEqual([{ item: "Run the API", kind: "duty" }, { item: "Postgres", kind: "stack" }, { item: "Rails", kind: "stack" }]);
    const before = showJob(job.id, d);

    await refreshContext({ job: job.id }, d);
    const after = showJob(job.id, d);
    expect(after.job).toMatchObject({ duties: ["Run the API"], roleStack: ["Postgres"], companyStack: ["Rails"], interview: ["Recruiter call"] });
    expect(after.job.stack).toBeUndefined();
    expect(after.job.requirements).toEqual(before.job.requirements);
    expect(after.fit).toEqual(before.fit);
    expect(after.fit?.stale).toBe(false);
  });

  test("no interview step is saved as not described; text that is no posting changes nothing", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "https://jobs.example/42" }, d);
    await checkSavedJob({ job: job.id }, d);
    const file = join(d.jobsDir(), `${job.id}.md`);
    const before = readFileSync(file, "utf8");
    await expect(refreshContext({ job: job.id }, { ...d, readContext: async () => ({ postingFound: false, context: [] }) })).rejects.toMatchObject({ status: 422 });
    expect(readFileSync(file, "utf8")).toBe(before);
    await refreshContext({ job: job.id }, { ...d, readContext: async () => ({ postingFound: true, context: [] }) });
    expect(showJob(job.id, d).job.interview).toEqual([]);
  });

  test("a job edited during the read is not overwritten", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "https://jobs.example/42" }, d);
    await checkSavedJob({ job: job.id }, d);
    const readContext = async () => {
      setRequirements(job.id, [{ id: "R1", requirement: "Go" }], d);
      return { postingFound: true, context: [] };
    };
    await expect(refreshContext({ job: job.id }, { ...d, readContext })).rejects.toMatchObject({ status: 409 });
    expect(showJob(job.id, d).job.requirements).toHaveLength(1);
  });
});

describe("show and fix the requirement list", () => {
  test("show before and after a check; a fixed list keeps ids, adds new ones, and the next check rates it", async () => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "https://jobs.example/42", company: "Acme" }, d);
    expect(showJob(job.id, d)).toEqual({ job: expect.objectContaining({ id: job.id }) });
    expect(showJob(job.id, d).job).not.toHaveProperty("posting");

    await checkSavedJob({ job: job.id }, d);
    const shown = showJob(job.id, d);
    expect(shown.fit?.stale).toBe(false);
    expect(shown.fit?.lines.map((l) => [l.ref, l.verdict, l.gap?.id])).toEqual([
      ["R1", "strong", undefined],
      ["R2", "gap", "GAP-ACME-BACKEND-ENGINEER-R2"],
      ["R3", "gap", "GAP-ACME-BACKEND-ENGINEER-R3"],
    ]);

    // Drop R2, reword R1, add a line: R1 keeps its id, the new line is R4 (R2 is never reused).
    const fixed = setRequirements(job.id, [
      { id: "R1", requirement: "Go, 3+ years" },
      { id: "R3", requirement: "Terraform", need: "nice" },
      { requirement: "English" },
    ], d);
    expect(fixed.requirements).toEqual([
      { id: "R1", requirement: "Go, 3+ years", need: "must" },
      { id: "R3", requirement: "Terraform", need: "nice" },
      { id: "R4", requirement: "English", need: "must" },
    ]);
    expect(readJob(job.id, d.jobsDir())?.posting).toBe(POSTING);
    expect(showJob(job.id, d).fit?.stale).toBe(true);

    const again = await checkSavedJob({ job: job.id }, d);
    expect(d.fixed[1]?.map((f) => [f.id, f.requirement])).toEqual([["R1", "Go, 3+ years"], ["R3", "Terraform"], ["R4", "English"]]);
    expect(again.gaps.removed).toEqual(["GAP-ACME-BACKEND-ENGINEER-R2"]);
    expect(showJob(job.id, d).fit?.stale).toBe(false);
  });

  test.each([
    [[], /JSON array/],
    [[{ requirement: " " }], /text/],
    [[{ id: "R1", requirement: "a" }, { id: "R1", requirement: "b" }], /twice/],
    [[{ id: "X1", requirement: "a" }], /R1, R2/],
    [[{ requirement: "a", need: "maybe" }], /need/],
  ])("bad requirement list %#", async (input, message) => {
    const d = deps();
    const { job } = await saveJobPosting({ posting: "https://jobs.example/42" }, d);
    expect(() => setRequirements(job.id, input, d)).toThrow(message);
  });
});

test("fmt rewrites an older job file in today's layout, same content; a second run changes nothing", () => {
  const d = deps();
  mkdirSync(d.jobsDir(), { recursive: true });
  writeFileSync(join(d.jobsDir(), "JOB-OLD.md"), `---\nid: JOB-OLD\nkind: job\ntitle: Lead\ncompany: ""\nurl: ""\nsaved: 2026-11-17\nrequirements:\n  R1: Go\nnice: []\nduties: []\nstack: []\n---\n\n${POSTING}\n`);
  const pick = () => {
    const job = readJob("JOB-OLD", d.jobsDir())!;
    return { title: job.title, saved: job.saved, posting: job.posting, requirements: job.requirements };
  };
  const before = pick();
  expect(formatJobs(d)).toEqual(["JOB-OLD"]);
  expect(pick()).toEqual(before);
  expect(readFileSync(join(d.jobsDir(), "JOB-OLD.md"), "utf8")).toContain("# Original posting\n\n");
  expect(formatJobs(d)).toEqual([]);
});

describe("HTTP", () => {
  const d = deps();
  const server = createGapServer(d);
  let base = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test("POST /jobs, POST /report {job}, GET /jobs and /gaps", async () => {
    const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body) });
    const saved = await post("/jobs", { posting: POSTING });
    expect(saved.status).toBe(201);
    const { job } = await saved.json();
    expect((await post("/jobs", { posting: POSTING })).status).toBe(200);

    const report = await (await post("/report", { job: job.id })).json();
    expect(report.gaps.written).toHaveLength(2);
    expect((await (await fetch(`${base}/jobs`)).json()).jobs[0]).not.toHaveProperty("posting");
    expect((await (await fetch(`${base}/gaps`)).json()).gaps).toHaveLength(2);
    expect((await post("/report", { job: "JOB-NONE" })).status).toBe(404);
  });
});
