import { readFit, writeFit, writeJob, writeJobGaps, type Job } from "@career/core";
import { checkSavedJob, loadGapBank } from "@career/gap-checker";
import { expect, test } from "vitest";
import { fitView, jobSummary } from "../src/fit.ts";
import type { DraftView, JobsResponse, JobView, SetupsResponse } from "../src/view.ts";
import { approveWordings, contribution, date, deps, job, outcome, role, text, withServer, wording } from "./helpers.ts";

/** A job with a must-have the check met, one it didn't, and a list that grew after the check. */
const wide: Job = { ...job, requirements: [
  { id: "R1", requirement: "Review retry policies.", need: "must" },
  { id: "R2", requirement: "Kubernetes", need: "nice" },
] };

async function checked() {
  const d = deps();
  writeJob(wide, d.jobsDir());
  await checkSavedJob({ job: job.id }, d);
  return { d, fit: readFit(job.id, d.fitsDir())! };
}

test("fitView: one row per requirement with the cited evidence and the gap files", async () => {
  const { d, fit } = await checked();
  const grown = { ...wide, requirements: [...wide.requirements!, { id: "R3", requirement: "Leading teams", need: "must" as const }] };
  const gap = { id: "GAP-ACME-LEAD-R2", job: job.id, ref: "R2", requirement: "Kubernetes", need: "nice" as const, verdict: "gap" as const, status: "closed" as const, found: "", checked: "", reasoning: "", citations: [] };
  const view = fitView(grown, fit, [gap], loadGapBank(d.bankDir));
  expect(view.rows.map((r) => [r.ref, r.verdict, r.claims.map((c) => c.id), r.gap])).toEqual([
    ["R1", "strong", [contribution], undefined],
    ["R2", "gap", [], { id: "GAP-ACME-LEAD-R2", status: "closed" }],
    ["R3", undefined, [], undefined],
  ]);
  expect(view.counts).toEqual({ strong: 1, partial: 0, gap: 1, mustStrong: 1, musts: 2 });
  expect(view.cvClaims.map((c) => c.id)).toEqual([contribution]);
  // The summary counts the new must-have too, and drops the posting.
  const summary = jobSummary(grown, fit);
  expect(summary).not.toHaveProperty("posting");
  expect(summary).toMatchObject({ requirements: 3, fit: { stale: true, counts: { mustStrong: 1, musts: 2 } } });
});

test("API: intake, check, then the fit view matches what the check wrote", async () => {
  const d = deps();
  await withServer(d, async (url) => {
    const post = (path: string, body: unknown) => fetch(url + path, { method: "POST", body: JSON.stringify(body) });
    const saved = await post("/api/cv/jobs", { posting: job.posting, title: "Lead", company: "Acme" });
    expect(saved.status).toBe(201);
    const { job: savedJob } = (await saved.json()) as { job: Job };
    expect(savedJob.id).toBe(job.id);
    expect((await post("/api/cv/jobs", { posting: job.posting })).status).toBe(200);
    expect(((await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as JobView).fit).toBeUndefined();

    writeJob({ ...savedJob, requirements: wide.requirements }, d.jobsDir());
    const check = await post(`/api/cv/jobs/${job.id}/check`, { model: "claude-opus-5-5" });
    expect(check.status).toBe(200);
    const view = (await check.json()) as JobView;
    expect(view.fit).toMatchObject({ checked: date, model: "claude-opus-5-5", stale: false });
    expect(view.fit!.rows.map((r) => [r.ref, r.verdict, r.claims.map((c) => c.id), r.gap?.id])).toEqual([
      ["R1", "strong", [contribution], undefined],
      ["R2", "gap", [], "GAP-ACME-LEAD-R2"],
    ]);
    const list = (await (await fetch(`${url}/api/cv/jobs`)).json()) as JobsResponse;
    expect(list.jobs.map((j) => [j.id, j.fit?.counts.strong])).toEqual([[job.id, 1]]);
    expect(list.models.length).toBeGreaterThan(0);

    expect((await fetch(`${url}/api/cv/jobs/JOB-NONE`)).status).toBe(404);
    expect((await post(`/api/cv/jobs/${job.id}/check`, { model: "gpt" })).status).toBe(400);
    expect((await post("/api/cv/jobs", { posting: "short" })).status).toBe(400);
    // Paths outside the CV app are left to the caller.
    expect((await fetch(`${url}/api/summary`)).status).toBe(418);
  });
});

test("an existing fit and gaps on disk show up unchanged", async () => {
  const { d, fit } = await checked();
  writeFit({ ...fit, summary: "Some fit." }, d.fitsDir());
  writeJobGaps(job.id, [{ ref: "R2", requirement: "Kubernetes", need: "nice", verdict: "gap", reasoning: "No evidence.", citations: [] }], "2026-11-17", d.gapsDir());
  await withServer(d, async (url) => {
    const view = (await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as JobView;
    expect(view.fit?.summary).toBe("Some fit.");
    expect(view.fit?.rows.find((r) => r.ref === "R2")?.gap).toEqual({ id: "GAP-ACME-LEAD-R2", status: "open" });
  });
});

test("API: a draft built from the fit, edited, reviewed, approved, exported, sent and downloaded", async () => {
  const { d } = await checked();
  approveWordings([wording], d);
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const view = async (r: Response) => (await r.json()) as DraftView;
    expect((await call("draft", "GET")).status).toBe(404);
    expect((await call("review", "POST", {})).status).toBe(404);
    const created = await call("draft", "POST", {});
    expect(created.status).toBe(201);
    const { draft } = await view(created);
    expect(draft.header[0]).toEqual({ text: "Alex Example", claims: ["PERSON.name"] });
    expect(draft.roles.map((r) => [r.heading, r.bullets])).toEqual([["Acme — Software Consultant", [{ text, claims: [contribution] }]]]);
    expect(((await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as JobView).draft).toEqual({ revision: 1, edited: date, fit: date });
    expect((await call("draft", "POST", {})).status).toBe(409);

    const edit = (bullets: { text: string; claims: string[] }[], summary = draft.summary) =>
      ({ header: draft.header, summary, skills: [], education: [], languages: [], roles: { [role]: bullets } });
    const saved = await view(await call("draft", "PUT", { revision: 1, draft: edit([{ text, claims: [contribution] }], [{ text: "Consultant for 5 years", claims: [contribution] }]) }));
    expect(saved.draft.revision).toBe(2);
    expect((await call("draft", "PUT", { revision: 1, draft: edit([]) })).status).toBe(409);
    expect((await call("draft", "PUT", { revision: 2, draft: edit([{ text: "18 to 3", claims: [outcome] }]) })).status).toBe(400);

    // A number nothing cited states: the code check blocks, and can't be approved over.
    const blocked = await view(await call("review", "POST", {}));
    expect(blocked.review).toMatchObject({ revision: 2, result: "blocked", code: [{ code: "number", at: "summary.0" }] });
    expect((await call("approve", "POST", { revision: 2, accept: ["summary.0"] })).status).toBe(409);
    const fixed = await view(await call("draft", "PUT", { revision: 2, draft: edit([{ text, claims: [contribution] }]) }));
    expect(fixed).toMatchObject({ reviewStale: true, draft: { revision: 3 } });
    expect((await call("review", "POST", { model: "gpt" })).status).toBe(400);
    expect((await view(await call("review", "POST", {}))).review!.result).toBe("clean");

    expect((await call("export", "POST", {})).status).toBe(409);
    expect((await call("approve", "POST", { revision: 3 })).status).toBe(200);
    expect((await call("export", "POST", { template: "fancy" })).status).toBe(409);
    expect((await call("sent", "POST", { revision: 3 })).status).toBe(409);
    expect((await view(await call("export", "POST", {}))).export).toMatchObject({ cv: "CV-ACME-LEAD", revision: 3, template: "ats" });
    const pdf = await call("export/pdf", "GET");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-disposition")).toBe('attachment; filename="Alex_Example_Acme_Lead_CV_r3.pdf"');
    const body = await pdf.text();
    expect(body).toContain(text);
    // The file you send carries no evidence ids.
    expect(body).not.toMatch(/<!--|CONTRIBUTION-/);
    expect((await view(await call("sent", "POST", { revision: 3 }))).versions[0]).toMatchObject({ revision: 3, sent: date });
    expect((await call("sent", "POST", { revision: 3 })).status).toBe(409);

    const history = (await (await call("versions", "GET")).json()) as { versions: { revision: number }[] };
    expect(history.versions.map((v) => v.revision)).toEqual([3]);
    expect((await call("versions/3", "GET")).status).toBe(200);
    expect((await call("versions/4/pdf", "GET")).status).toBe(404);
  });
});

test("API: Wordings and Setups are previewed, then saved only with the preview's token and a confirmation", async () => {
  const d = deps();
  await withServer(d, async (url) => {
    const post = async (path: string, body: unknown) => {
      const r = await fetch(`${url}/api/cv/${path}`, { method: "POST", body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as { token: string } };
    };
    const setup = { id: "SETUP-CONSULTING", title: "Consulting", headline: "Consultant", wordings: [wording.id] };
    for (const [path, body] of [["wordings", { wordings: [wording] }], ["setups", { setup }]] as const) {
      const { body: { token } } = await post(path, body);
      expect((await post(path, { ...body, token })).status).toBe(409);
      expect((await post(path, { ...body, token: "other", confirmed: true })).status).toBe(409);
      expect((await post(path, { ...body, token, confirmed: true })).status).toBe(200);
    }
    const created = await fetch(`${url}/api/cv/setups/${setup.id}/draft`, { method: "POST", body: "{}" });
    expect(((await created.json()) as DraftView).draft).toMatchObject({ id: "CV-GENERIC-CONSULTING", job: "", setup: setup.id, headline: "Consultant" });
    const listed = (await (await fetch(`${url}/api/cv/setups`)).json()) as SetupsResponse;
    expect(listed.setups).toEqual([{ id: setup.id, title: "Consulting", headline: "Consultant", descriptor: "", wordings: 1, draft: { revision: 1, edited: date } }]);
    expect((await fetch(`${url}/api/cv/setups/SETUP-NONE/draft`, { method: "POST", body: "{}" })).status).toBe(404);
  });
});
