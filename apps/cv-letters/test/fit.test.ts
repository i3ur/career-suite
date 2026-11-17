import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFit, writeJob, writeJobGaps, type Fit, type Job } from "@career/core";
import { checkCitations, type GapBank } from "@career/gap-checker";
import { describe, expect, test } from "vitest";
import { handleCvApi, type CvDeps } from "../src/api.ts";
import { fitView, jobSummary } from "../src/fit.ts";
import type { JobView, JobsResponse } from "../src/view.ts";

const bank: GapBank = {
  claims: [
    { id: "CLM-GO-01", statement: "Used Go at Acme.", wording: ["Wrote Go services"] },
    { id: "CLM-AWS-01", statement: "Took an AWS course.", wording: [] },
  ],
  roles: [],
};

const job: Job = {
  id: "JOB-ACME-LEAD",
  title: "Lead",
  company: "Acme",
  saved: "2026-11-17",
  posting: "Lead at Acme. You know Go, AWS and Kubernetes, and you have led teams before.",
  requirements: [
    { id: "R1", requirement: "Go", need: "must" },
    { id: "R2", requirement: "AWS", need: "nice" },
    { id: "R3", requirement: "Kubernetes", need: "must" },
    { id: "R4", requirement: "Leading teams", need: "must" },
  ],
};

const fit: Fit = {
  id: "FIT-ACME-LEAD",
  job: job.id,
  checked: "2026-11-17",
  model: "claude-sonnet-5-5",
  summary: "Some fit.",
  lines: [
    { ref: "R1", verdict: "strong", claims: ["CLM-GO-01"], reasoning: "You wrote Go services." },
    { ref: "R2", verdict: "partial", claims: ["CLM-AWS-01", "CLM-GONE-01"], reasoning: "A course only." },
    { ref: "R3", verdict: "gap", claims: [], reasoning: "No claim." },
  ],
};

describe("fitView", () => {
  test("one row per requirement with the cited Claims' text and the gap files", () => {
    const view = fitView(
      job,
      fit,
      [
        { id: "GAP-ACME-LEAD-R2", job: job.id, ref: "R2", requirement: "AWS", need: "nice", verdict: "partial", status: "open", found: "", checked: "", reasoning: "" },
        { id: "GAP-ACME-LEAD-R3", job: job.id, ref: "R3", requirement: "K8s", need: "must", verdict: "gap", status: "closed", found: "", checked: "", reasoning: "" },
      ],
      bank,
    );
    expect(view.rows.map((r) => [r.ref, r.verdict, r.claims, r.gap])).toEqual([
      ["R1", "strong", [{ id: "CLM-GO-01", text: "Wrote Go services" }], undefined],
      ["R2", "partial", [{ id: "CLM-AWS-01", text: "Took an AWS course." }, { id: "CLM-GONE-01", missing: true }], { id: "GAP-ACME-LEAD-R2", status: "open" }],
      ["R3", "gap", [], { id: "GAP-ACME-LEAD-R3", status: "closed" }],
      ["R4", undefined, [], undefined],
    ]);
    expect(view.counts).toEqual({ strong: 1, partial: 1, gap: 1, mustStrong: 1, musts: 3 });
    expect(view.cvClaims.map((c) => c.id)).toEqual(["CLM-GO-01", "CLM-AWS-01", "CLM-GONE-01"]);
  });

  test("jobSummary counts musts from the job's list and drops the posting", () => {
    const summary = jobSummary(job, fit);
    expect(summary).not.toHaveProperty("posting");
    expect(summary).toMatchObject({ requirements: 4, fit: { checked: "2026-11-17", counts: { strong: 1, partial: 1, gap: 1, mustStrong: 1, musts: 2 } } });
  });
});

function deps(): CvDeps {
  const root = mkdtempSync(join(tmpdir(), "cv-api-"));
  return {
    loadBank: () => bank,
    generate: async (b, _posting, model, list) =>
      ({
        ...checkCitations(
          {
            postingFound: true,
            summary: "Checked.",
            requirements: (list ?? []).map((f) => ({
              requirement: f.requirement,
              kind: f.kind,
              verdict: f.id === "R1" ? ("strong" as const) : ("gap" as const),
              reasoning: `Line ${f.id}.`,
              claimIds: f.id === "R1" ? ["CLM-GO-01"] : [],
            })),
          },
          b,
        ),
        model,
      }),
    fetchUrl: async () => {
      throw new Error("no fetch in tests");
    },
    readFile: async () => {
      throw new Error("no files in tests");
    },
    jobsDir: () => join(root, "jobs"),
    gapsDir: () => join(root, "gaps"),
    fitsDir: () => join(root, "fits"),
    today: () => "2026-11-18",
  };
}

async function withServer<T>(d: CvDeps, run: (url: string) => Promise<T>): Promise<T> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    void handleCvApi(req, res, path, d).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

describe("handleCvApi", () => {
  test("intake, check, then the fit view matches what the check wrote", async () => {
    const d = deps();
    await withServer(d, async (url) => {
      const post = (path: string, body: unknown) => fetch(url + path, { method: "POST", body: JSON.stringify(body) });

      const saved = await post("/api/cv/jobs", { posting: job.posting, title: "Lead", company: "Acme" });
      expect(saved.status).toBe(201);
      const { job: savedJob } = (await saved.json()) as { job: Job };
      expect(savedJob.id).toBe("JOB-ACME-LEAD");
      expect((await post("/api/cv/jobs", { posting: job.posting })).status).toBe(200);

      const before = (await (await fetch(`${url}/api/cv/jobs/${savedJob.id}`)).json()) as JobView;
      expect(before.fit).toBeUndefined();

      // A saved job without a requirement list: the fake rates nothing, so give it one first.
      writeJob({ ...savedJob, requirements: job.requirements }, d.jobsDir());
      const checked = await post(`/api/cv/jobs/${savedJob.id}/check`, { model: "claude-opus-5-5" });
      expect(checked.status).toBe(200);
      const view = (await checked.json()) as JobView;
      expect(view.fit).toMatchObject({ checked: "2026-11-18", model: "claude-opus-5-5", summary: "Checked." });
      expect(view.fit!.rows.map((r) => [r.ref, r.verdict, r.claims.map((c) => c.id), r.gap?.id])).toEqual([
        ["R1", "strong", ["CLM-GO-01"], undefined],
        ["R2", "gap", [], "GAP-ACME-LEAD-R2"],
        ["R3", "gap", [], "GAP-ACME-LEAD-R3"],
        ["R4", "gap", [], "GAP-ACME-LEAD-R4"],
      ]);

      const list = (await (await fetch(`${url}/api/cv/jobs`)).json()) as JobsResponse;
      expect(list.jobs.map((j) => [j.id, j.fit?.counts.strong])).toEqual([["JOB-ACME-LEAD", 1]]);
      expect(list.models.length).toBeGreaterThan(0);

      expect((await fetch(`${url}/api/cv/jobs/JOB-NONE`)).status).toBe(404);
      expect((await post(`/api/cv/jobs/JOB-ACME-LEAD/check`, { model: "gpt" })).status).toBe(400);
      expect((await post("/api/cv/jobs", { posting: "short" })).status).toBe(400);
    });
  });

  test("leaves other paths to the caller", async () => {
    const d = deps();
    await withServer(d, async (url) => expect((await fetch(`${url}/api/summary`)).status).toBe(418));
  });
});

test("an existing fit and gaps on disk show up unchanged", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  writeJobGaps(job.id, [{ ref: "R3", requirement: "Kubernetes", need: "must", verdict: "gap", reasoning: "No claim." }], "2026-11-17", d.gapsDir());
  await withServer(d, async (url) => {
    const view = (await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as JobView;
    expect(view.fit?.summary).toBe("Some fit.");
    expect(view.fit?.rows.find((r) => r.ref === "R3")?.gap).toEqual({ id: "GAP-ACME-LEAD-R3", status: "open" });
  });
});
