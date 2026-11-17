import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSetups, readVersion, v2, writeFit, writeJob, writeJobGaps, writeSetup, type Fit, type Job } from "@career/core";
import { checkCitations, type GapBank } from "@career/gap-checker";
import { describe, expect, test } from "vitest";
import { handleCvApi, type CvDeps } from "../src/api.ts";
import { RenderError, type Renderer, type RenderRequest } from "../src/export.ts";
import { fitView, jobSummary } from "../src/fit.ts";
import { linesToJudge } from "../src/judge.ts";
import type { DraftView, JobView, JobsResponse, SetupsResponse } from "../src/view.ts";

const bank: GapBank = {
  claims: [
    { id: "CLM-GO-01", statement: "Used Go at Acme.", wording: ["Wrote Go services"] },
    { id: "CLM-AWS-01", statement: "Took an AWS course.", wording: [] },
  ],
  roles: [],
};

/** The same Claims as Bank v2, for drafting: a name, one Role with its title, and the Go Claim on it. */
function entity(id: string, kind: string, fields: Record<string, string | string[]>): v2.Entity {
  return { id, kind, fields, body: "", file: `${kind}s/${id}.md`, text: "" };
}
const approved = (statement: string, wording: string[]) => ({ statement, wording, approved: v2.approvalHash(statement, wording) });
const bankV2 = new v2.BankV2("/bank", undefined, [
  entity("ROLE-ACME-2020", "role", { employer: "Acme", title: "Lead", start: "2020-01", end: "present" }),
  entity("CLM-PROFILE-NAME-01", "claim", { ...approved("Name.", ["Ada Example"]), visibility: "public_cv", role_tags: ["identity"] }),
  entity("CLM-ACME-TITLE-01", "claim", { ...approved("Title.", ["Lead, Acme"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-GO-01", "claim", { ...approved("Used Go at Acme.", ["Wrote Go services"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-AWS-01", "claim", { statement: "Took an AWS course.", visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
], []);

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
    cvsDir: () => join(root, "cvs"),
    applicationsDir: () => join(root, "applications"),
    readBank: () => bankV2,
    today: () => "2026-11-18",
    renderer: fakeRenderer([]),
    // Flags every line in your own words that says "led".
    judge: async (draft, b) => {
      const lines = linesToJudge(draft, b);
      const own = lines.filter((l) => l.text.includes("led"));
      return { findings: own.map((l) => ({ at: l.at, text: l.text, reason: "Adds 'led'." })), judged: lines.length, model: "fake" };
    },
  };
}

/** Writes the input text as both files, or fails when the input contains "FAIL". */
function fakeRenderer(seen: RenderRequest[]): Renderer {
  return {
    templates: async () => ({ default: "ats", templates: [{ id: "ats", name: "ATS", description: "One column." }] }),
    render: async (r) => {
      seen.push(r);
      const text = readFileSync(r.input, "utf8");
      if (text.includes("FAIL")) throw new RenderError("render QA failed: too wide");
      writeFileSync(r.docx, `docx ${text}`);
      writeFileSync(r.pdf, `pdf ${text}`);
    },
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

test("draft: built from the fit, edited, and checked on save", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  await withServer(d, async (url) => {
    const call = (method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/draft`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    expect((await call("GET")).status).toBe(404);
    // No fit yet: nothing to draft from.
    expect((await call("POST", {})).status).toBe(409);

    writeFit(fit, d.fitsDir());
    const created = await call("POST", {});
    expect(created.status).toBe(201);
    const view = (await created.json()) as DraftView;
    // R1's CLM-GO-01 and R2's CLM-AWS-01 (partial); CLM-GONE-01 is not in the bank.
    expect(view.draft.header).toEqual([{ text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] }]);
    expect(view.draft.roles.map((r) => [r.heading, r.claims, r.bullets])).toEqual([
      ["Acme — Lead", ["CLM-ACME-TITLE-01"], [
        { text: "Wrote Go services", claims: ["CLM-GO-01"] },
        { text: "Took an AWS course.", claims: ["CLM-AWS-01"] },
      ]],
    ]);
    // No Summary Claim in the fit: the Summary leads with the first two bullets.
    expect(view.draft.summary.map((l) => l.claims)).toEqual([["CLM-GO-01"], ["CLM-AWS-01"]]);
    expect(view.issues.map((i) => [i.code, i.at])).toEqual([
      ["wording-not-approved", "summary.1"],
      ["wording-not-approved", "role.ROLE-ACME-2020.1"],
    ]);
    expect(view.unused).toEqual([]);
    expect(view.claims["CLM-GO-01"]).toMatchObject({ approved: true, allowed: true, wordings: ["Wrote Go services"] });
    expect(((await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as JobView).draft).toEqual({ revision: 1, edited: "2026-11-18", fit: "2026-11-17" });
    expect((await call("POST", {})).status).toBe(409);

    const { draft } = view;
    const edit = (bullets: { text: string; claims: string[] }[]) => ({
      header: draft.header, summary: [{ text: "Go engineer", claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [],
      roles: { "ROLE-ACME-2020": bullets },
    });
    const saved = await call("PUT", { revision: 1, draft: edit([{ text: "Built Go services", claims: ["CLM-GO-01"] }]) });
    expect(saved.status).toBe(200);
    const after = (await saved.json()) as DraftView;
    expect(after.draft.revision).toBe(2);
    expect(after.draft.roles[0]!.bullets).toEqual([{ text: "Built Go services", claims: ["CLM-GO-01"] }]);
    expect(after.issues.map((i) => i.code)).toEqual(["edited", "edited"]);
    expect(after.unused).toEqual(["CLM-AWS-01"]);

    expect((await call("PUT", { revision: 1, draft: edit([]) })).status).toBe(409);
    const refused = await call("PUT", { revision: 2, draft: edit([{ text: "Ran Kubernetes", claims: ["CLM-K8S-01"] }]) });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain("CLM-K8S-01");
    expect((await call("PUT", { revision: 2, draft: edit([{ text: "x <!-- y -->", claims: [] }]) })).status).toBe(400);

    const replaced = (await (await call("POST", { replace: true })).json()) as DraftView;
    expect([replaced.draft.revision, replaced.draft.summary.length]).toEqual([3, 2]);
  });
});

test("review: the code check and the judge, saved beside the draft and shown with it", async () => {
  const seen: string[][] = [];
  const d: CvDeps = {
    ...deps(),
    judge: async (draft, b) => {
      const lines = linesToJudge(draft, b);
      seen.push(lines.map((l) => l.at));
      const own = lines.filter((l) => l.text.includes("led"));
      return { findings: own.map((l) => ({ at: l.at, text: l.text, reason: "Adds 'led'." })), judged: lines.length, model: "fake" };
    },
  };
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    expect((await call("review", "POST", {})).status).toBe(404);
    const created = (await (await call("draft", "POST", {})).json()) as DraftView;
    expect(created.review).toBeUndefined();

    const clean = (await (await call("review", "POST", {})).json()) as DraftView;
    expect(clean.review).toMatchObject({ id: "REVIEW-ACME-LEAD", revision: 1, result: "clean", code: [], judge: [], judged: 0, model: "fake" });
    // Every line copies a wording or statement: nothing to judge.
    expect(seen).toEqual([[]]);

    const { draft } = created;
    const saved = (await (
      await call("draft", "PUT", {
        revision: 1,
        draft: {
          header: draft.header, summary: [{ text: "Go engineer for 5 years", claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [],
          roles: { "ROLE-ACME-2020": [{ text: "Wrote Go services", claims: ["CLM-GO-01"] }, { text: "Go services, led", claims: ["CLM-GO-01"] }] },
        },
      })
    ).json()) as DraftView;
    // The saved review is now out of date, and still shown.
    expect([saved.draft.revision, saved.review?.revision]).toEqual([2, 1]);

    const blocked = (await (await call("review", "POST", {})).json()) as DraftView;
    expect(seen[1]).toEqual(["summary.0", "role.ROLE-ACME-2020.1"]);
    expect(blocked.review).toMatchObject({
      revision: 2,
      result: "blocked",
      code: [{ code: "number", at: "summary.0" }],
      judge: [{ at: "role.ROLE-ACME-2020.1", reason: "Adds 'led'." }],
    });
    expect(((await (await call("draft", "GET")).json()) as DraftView).review).toEqual(blocked.review);
    expect((await call("review", "POST", { model: "gpt" })).status).toBe(400);
  });
});

test("export: the saved draft through the renderer to cvs/, then downloaded under a CV file name", async () => {
  const seen: RenderRequest[] = [];
  const d: CvDeps = { ...deps(), renderer: fakeRenderer(seen) };
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    expect((await fetch(`${url}/api/cv/templates`).then((r) => r.json())) as unknown).toMatchObject({ default: "ats" });
    expect((await call("export", "POST", {})).status).toBe(404);
    const created = (await (await call("draft", "POST", {})).json()) as DraftView;
    expect(created.export).toBeUndefined();
    expect((await call("export/pdf", "GET")).status).toBe(404);
    // Export renders only an approved revision.
    const unapproved = await call("export", "POST", {});
    expect([unapproved.status, ((await unapproved.json()) as { error: string }).error]).toEqual([409, "Approve revision 1 first: export renders only an approved revision."]);
    await call("review", "POST", {});
    expect((await call("approve", "POST", { revision: 1 })).status).toBe(200);
    expect((await call("export", "POST", { template: "fancy" })).status).toBe(400);
    expect((await call("export", "POST", { revision: 7 })).status).toBe(409);

    const exported = (await (await call("export", "POST", {})).json()) as DraftView;
    expect(exported.export).toEqual({ id: "EXPORT-ACME-LEAD", cv: "CV-ACME-LEAD", revision: 1, template: "ats", exported: "2026-11-18" });
    // The renderer read the draft's Markdown, citations and all, under a small front matter.
    const input = seen[0]!;
    expect(input.template).toBe("ats");
    expect(existsSync(input.input)).toBe(false);
    const pdf = await call("export/pdf", "GET");
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-disposition")).toBe('attachment; filename="Ada_Example_Acme_Lead_CV.pdf"');
    const body = await pdf.text();
    expect(body).toContain("pdf ---\nid: CV-ACME-LEAD\nrevision: 1\n---");
    expect(body).toContain("# Ada Example <!-- CLM-PROFILE-NAME-01 -->");
    expect(readFileSync(join(d.cvsDir(), "CV-ACME-LEAD.docx"), "utf8")).toMatch(/^docx /);

    // A failed render keeps the last export whole and says why.
    const { draft } = created;
    await call("draft", "PUT", {
      revision: 1,
      draft: { header: draft.header, summary: [{ text: "FAIL Go", claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [], roles: {} },
    });
    await call("review", "POST", {});
    await call("approve", "POST", { revision: 2 });
    const failed = await call("export", "POST", {});
    expect(failed.status).toBe(422);
    expect(((await failed.json()) as { error: string }).error).toBe("Export failed: render QA failed: too wide");
    const after = (await (await call("draft", "GET")).json()) as DraftView;
    expect([after.draft.revision, after.export?.revision]).toEqual([2, 1]);
    expect(await (await call("export/pdf", "GET")).text()).toBe(body);
  });
});

test("approve, mark sent and versions: a judge flag you accept, the files that went out, and the application folder", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  mkdirSync(join(d.applicationsDir!(), "acme"), { recursive: true });
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const error = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];
    const { draft } = (await (await call("draft", "POST", {})).json()) as DraftView;
    const save = (revision: number, summary: string) =>
      call("draft", "PUT", { revision, draft: { header: draft.header, summary: [{ text: summary, claims: ["CLM-GO-01"] }], skills: [], education: [], languages: [], roles: {}, headline: "Go Lead" } });

    expect(await error(await call("approve", "POST", { revision: 1 }))).toEqual([409, "Review revision 1 first: approving needs its review."]);
    expect((await call("approve", "POST", {})).status).toBe(400);

    // A number no Claim states: the code check blocks, and can't be approved over.
    expect(((await (await save(1, "Go for 5 years")).json()) as DraftView).draft.headline).toBe("Go Lead");
    await call("review", "POST", {});
    expect((await error(await call("approve", "POST", { revision: 2, accept: ["summary.0"] })))[0]).toBe(409);

    // The judge's flag blocks until you accept it.
    await save(2, "Go services, led");
    await call("review", "POST", {});
    expect(await error(await call("approve", "POST", { revision: 3 }))).toEqual([
      409,
      "The judge flagged 1 line: fix it, or accept each flag you disagree with (summary.0).",
    ]);
    expect((await call("sent", "POST", { revision: 3 })).status).toBe(409);
    const approved = (await (await call("approve", "POST", { revision: 3, accept: ["summary.0"] })).json()) as DraftView;
    expect(approved.versions).toEqual([
      { id: "CV-ACME-LEAD-r3", cv: "CV-ACME-LEAD", revision: 3, approved: "2026-11-18", reviewed: "2026-11-18", model: "fake", accepted: [{ at: "summary.0", text: "Go services, led", reason: "Adds 'led'." }] },
    ]);
    const kept = readVersion("CV-ACME-LEAD", 3, d.cvsDir())!;
    expect([kept.draft.summary, kept.draft.headline]).toEqual([[{ text: "Go services, led", claims: ["CLM-GO-01"] }], "Go Lead"]);

    // Sent needs the export of that revision.
    expect(await error(await call("sent", "POST", { revision: 3 }))).toEqual([409, "Export revision 3 first: marking it sent keeps the files you sent."]);
    await call("export", "POST", {});
    expect((await call("sent", "POST", { revision: 3, application: "nope" })).status).toBe(400);
    const sent = (await (await call("sent", "POST", { revision: 3, application: "acme" })).json()) as DraftView;
    expect(sent.versions[0]).toMatchObject({ sent: "2026-11-18", template: "ats", application: "acme" });
    expect((await call("sent", "POST", { revision: 3 })).status).toBe(409);
    const pdf = await call("versions/3/pdf", "GET");
    expect(pdf.headers.get("content-disposition")).toBe('attachment; filename="Ada_Example_Acme_Lead_CV_r3.pdf"');
    const sentPdf = await pdf.text();
    // The renderer printed the headline under the name.
    expect(sentPdf).toContain("# Ada Example <!-- CLM-PROFILE-NAME-01 -->\n**Go Lead**\n");
    // Career Tracker's dashboard finds it through the accepted pointer.
    const folder = join(d.applicationsDir!(), "acme");
    expect(readFileSync(join(folder, "accepted"), "utf8")).toBe(
      "kind: cv-accepted\nrevision: 3\ndraft: ../../cvs/versions/CV-ACME-LEAD-r3.md\ncv: Ada_Example_Acme_Lead_CV.pdf\n",
    );
    expect(readFileSync(join(folder, "Ada_Example_Acme_Lead_CV.pdf"), "utf8")).toBe(sentPdf);

    // A later revision and export leave the sent files as they were.
    await save(3, "Wrote Go services");
    await call("review", "POST", {});
    await call("approve", "POST", { revision: 4 });
    await call("export", "POST", {});
    expect(await (await call("versions/3/pdf", "GET")).text()).toBe(sentPdf);
    expect((await call("versions/4/pdf", "GET")).status).toBe(404);
    const apps = (await (await fetch(`${url}/api/cv/applications`)).json()) as { applications: string[] };
    expect(apps.applications).toEqual(["acme"]);
  });
});

test("generic CV: drafted from a saved setup's Claims and headline, then reviewed, approved and exported", async () => {
  const d = deps();
  writeSetup({ id: "SETUP-GO", title: "Go engineer", headline: "Senior Go Engineer", descriptor: "Go · Services", default: true, claims: ["CLM-GO-01", "CLM-NOT-THERE-01"], notes: "" }, d.cvsDir());
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/setups/SETUP-GO/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const listed = (await (await fetch(`${url}/api/cv/setups`)).json()) as SetupsResponse;
    expect(listed.setups).toEqual([{ id: "SETUP-GO", title: "Go engineer", headline: "Senior Go Engineer", descriptor: "Go · Services", default: true, claims: 2 }]);
    expect((await fetch(`${url}/api/cv/setups/SETUP-NONE/draft`, { method: "POST", body: "{}" })).status).toBe(404);

    const created = (await (await call("draft", "POST", {})).json()) as DraftView;
    expect(created.draft).toMatchObject({ id: "CV-GENERIC-GO", job: "", setup: "SETUP-GO", fit: "", headline: "Senior Go Engineer", descriptor: "Go · Services" });
    expect(created.title).toBe("Go engineer");
    expect(created.draft.roles.map((r) => r.bullets.map((b) => b.claims))).toEqual([[["CLM-GO-01"]]]);
    // A Claim outside the setup is refused.
    const { draft } = created;
    const refused = await call("draft", "PUT", { revision: 1, draft: { header: draft.header, summary: [{ text: "AWS", claims: ["CLM-AWS-01"] }], skills: [], education: [], languages: [], roles: {} } });
    expect(((await refused.json()) as { error: string }).error).toContain("this setup");

    await call("review", "POST", {});
    await call("approve", "POST", { revision: 1 });
    const exported = (await (await call("export", "POST", {})).json()) as DraftView;
    expect(exported.export).toMatchObject({ id: "EXPORT-GENERIC-GO", cv: "CV-GENERIC-GO", revision: 1 });
    expect((await call("export/pdf", "GET")).headers.get("content-disposition")).toBe('attachment; filename="Ada_Example_Senior_Go_Engineer_CV.pdf"');
    expect(readSetups(d.cvsDir()).map((s) => s.id)).toEqual(["SETUP-GO"]);

    // A new job CV starts with the default setup's headline.
    const jobCv = (await (await fetch(`${url}/api/cv/jobs/${job.id}/draft`, { method: "POST", body: "{}" })).json()) as DraftView;
    expect([jobCv.draft.headline, jobCv.draft.descriptor]).toEqual(["Senior Go Engineer", "Go · Services"]);
  });
});
