import { writeFileSync } from "node:fs";
import { dataFolder, dataRootOf, writeJob } from "@career/core";
import { checkSavedJob } from "@career/gap-checker";
import { afterEach, expect, test, vi } from "vitest";
import type { DraftView } from "../src/view.ts";
import { approveWordings, contribution, cv, deps, job, text, withServer, wording } from "./helpers.ts";

/** The Summary's two model calls (writer, then editor), through the API and the CLI. */

afterEach(() => vi.unstubAllEnvs());

async function setup() {
  const d = deps();
  writeJob(job, d.jobsDir());
  approveWordings([wording], d);
  await checkSavedJob({ job: job.id }, d);
  return d;
}

/** Answers the next model calls with these values, whatever the request. */
function answers(d: ReturnType<typeof deps>, ...values: unknown[]) {
  const usual = d.callModel!;
  d.callModel = (async (request: Parameters<typeof usual>[0]) =>
    values.length ? { output: request.schema.parse(values.shift()), model: request.model, mode: "local", usage: {} } : usual(request)) as typeof usual;
}

test("the CLI and API pass each task's effective settings to the model call", async () => {
  const d = await setup();
  vi.stubEnv("CV_SUMMARY_MODEL", undefined);
  vi.stubEnv("REVIEW_MODEL", undefined);
  writeFileSync(dataFolder(dataRootOf(d.cvsDir())).models, `
    [cv.summary.writer]
    model = "gpt-6.3-astra"
    effort = "high"
    [cv.summary.editor]
    model = "claude-sonnet-5-5"
    effort = "low"
    [cv.summary.evaluator]
    model = "gpt-6.2-sol"
    [cv.review]
    model = "gpt-6.2-sol"
    effort = "high"
  `);
  expect((await cv(d, "draft", "new", job.id)).code).toBe(0);
  await withServer(d, async (url) => {
    const again = (body: unknown) => fetch(`${url}/api/cv/jobs/${job.id}/draft/summary`, { method: "POST", body: JSON.stringify(body) });
    expect((await again({ revision: 1, model: "gpt" })).status).toBe(400);
    expect((await again({ revision: 7 })).status).toBe(409);
    const written = await again({ revision: 1, model: "claude-opus-5-5", effort: "medium" });
    expect(written.status).toBe(200);
    expect(await written.json()).toMatchObject({ draft: { revision: 2, headline: "Software Consultant" } });
  });
  expect((await cv(d, "review", job.id, "--effort", "low")).code).toBe(0);
  expect(d.calls.map((c) => [c.model, c.effort])).toEqual([
    ["gpt-6.3-astra", "high"],
    ["claude-sonnet-5-5", "low"],
    ["claude-opus-5-5", "medium"],
    ["claude-opus-5-5", "medium"],
    ["gpt-6.2-sol", "low"],
  ]);
});

test("writing the Summary again changes only the headline, descriptor and Summary", async () => {
  const d = await setup();
  const first = (await cv(d, "draft", "new", job.id, "--json")).json() as DraftView;
  const [title, fact] = ["role", "contribution"].map((kind) => d.calls[0]!.input.evidence.find((e: { kind: string }) => e.kind === kind).label);
  const summary = [{ text: "Reviews retry policies. Recommends request keys.", cites: [fact] }];
  answers(d, { headline: { text: "Consultant", cites: [title] }, descriptor: { text: "", cites: [] }, summary }, { summary });
  const again = (await cv(d, "draft", "summary", job.id, "--revision", "1", "--json")).json() as DraftView;
  expect(again.draft).toMatchObject({ revision: 2, headline: "Consultant" });
  expect(again.draft.summary).toEqual([
    { text: "Reviews retry policies.", claims: [contribution] },
    { text: "Recommends request keys.", claims: [contribution] },
  ]);
  expect(again.draft.roles).toEqual(first.draft.roles);
});

test("a Summary with no evidence, or citing what it was not given, saves no revision", async () => {
  const d = await setup();
  await cv(d, "draft", "new", job.id);
  const before = (await cv(d, "draft", "show", job.id, "--json")).json().draft;
  const evidence = d.calls[0]!.input.evidence as { kind: string; label: string }[];
  const headline = { text: "Consultant", cites: [evidence.find((e) => e.kind === "role")!.label] };
  const good = { headline, descriptor: { text: "", cites: [] }, summary: [{ text, cites: [evidence.find((e) => e.kind === "contribution")!.label] }] };
  for (const invalid of [[], [{ text: "No evidence", cites: [] }], [{ text: "Invented", cites: ["E999"] }]]) {
    answers(d, good, { summary: invalid });
    expect((await cv(d, "draft", "summary", job.id, "--revision", "1")).code, JSON.stringify(invalid)).toBe(1);
  }
  expect((await cv(d, "draft", "show", job.id, "--json")).json().draft).toEqual(before);
});
