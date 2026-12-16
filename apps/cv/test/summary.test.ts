import { writeFileSync } from "node:fs";
import { codeCheck, dataFolder, dataRootOf, v2, writeFit, writeJob } from "@career/core";
import * as gap from "@career/gap-checker";
import { expect, test, vi } from "vitest";
import type { CvDeps } from "../src/api.ts";
import { runCv } from "../src/cli.ts";
import { sourceClaims } from "../src/draft.ts";
import { editSummaryText, summaryPrompt, type WrittenSummary } from "../src/summary.ts";
import type { DraftView } from "../src/view.ts";
import { approved, bankV2, deps, entity, fit, job, withServer } from "./helpers.ts";

// The test bank plus a tenure Claim no fit line matches, and a hidden Claim.
const bank = new v2.BankV2("/bank", undefined, [
  ...bankV2.entities,
  entity("CLM-TENURE-SOFTWARE-01", "claim", { ...approved("20+ years of software development.", ["20+ years of software development"]), visibility: "public_cv", role_tags: ["x"] }),
  entity("CLM-PRIVATE-01", "claim", { ...approved("A private fact.", ["Private"]), visibility: "private", role_tags: ["x"] }),
], []);

const writes = (w: Partial<WrittenSummary>) => async () => ({ headline: "", descriptor: "", summary: [], model: "fake", ...w });

function setup(writer: CvDeps["summaryWriter"]): CvDeps {
  const d: CvDeps = { ...deps(), readBank: () => bank, summaryWriter: writer };
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  return d;
}

test("the writer sees the posting, the whole fit, the roles, every approved CV Claim and the CV's other lines", async () => {
  let prompt = "";
  const d = setup(async (input, b) => {
    prompt = summaryPrompt(input, b);
    return { headline: "", descriptor: "", summary: [] };
  });
  await withServer(d, async (url) => {
    expect((await fetch(`${url}/api/cv/jobs/${job.id}/draft`, { method: "POST", body: "{}" })).status).toBe(201);
  });
  expect(prompt).toContain(job.posting);
  // Gaps too, so the writer knows what not to claim.
  expect(prompt).toContain('<requirement id="R3" need="must" fit="gap" claims="">Kubernetes</requirement>');
  expect(prompt).toContain('<role id="ROLE-ACME-2020" employer="Acme" title="Lead" dates="January 2020–Present" />');
  // Not only the fit's Claims: the tenure Claim no requirement matched.
  expect(prompt).toContain('<claim id="CLM-TENURE-SOFTWARE-01">');
  expect(prompt).toContain('<claim id="CLM-GO-01" role="ROLE-ACME-2020">');
  // Not the hidden Claim, the profile parts, or a Claim whose wordings are not approved.
  expect(prompt).not.toContain("CLM-PRIVATE-01");
  expect(prompt).not.toContain('<claim id="CLM-PROFILE-NAME-01"');
  expect(prompt).not.toContain('<claim id="CLM-AWS-01"');
  expect(prompt).toContain('<line section="role" role="ROLE-ACME-2020">Wrote Go services</line>');
});

test("a Summary line may cite any approved CV Claim; other lines keep the fit's list", async () => {
  const d = setup(
    writes({
      headline: "Software Engineer",
      descriptor: "Go · Services",
      summary: [
        { text: "Software engineer with 20+ years of software development.", cites: ["CLM-TENURE-SOFTWARE-01", "CLM-PRIVATE-01"] },
        { text: "Writes Go services.", cites: ["CLM-GO-01"] },
      ],
    }),
  );
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const view = (await (await call("draft", "POST", {})).json()) as DraftView;
    expect(view.draft.headline).toBe("Software Engineer");
    // The hidden Claim is dropped; the tenure Claim outside the fit stays.
    expect(view.draft.summary.map((l) => l.claims)).toEqual([["CLM-TENURE-SOFTWARE-01"], ["CLM-GO-01"]]);
    expect(view.issues.filter((i) => i.level !== "note")).toEqual([expect.objectContaining({ code: "wording-not-approved", at: "role.ROLE-ACME-2020.1" })]);
    expect(view.claims["CLM-TENURE-SOFTWARE-01"]).toMatchObject({ allowed: false, summary: true });
    const allowed = sourceClaims({ job, fit }, bank, view.draft);
    expect(codeCheck(view.draft, bank, allowed)).toEqual([]);

    // The same Claim in a role bullet is still refused.
    const { draft } = view;
    const edit = { header: draft.header, summary: draft.summary, skills: [], education: [], languages: [], roles: { "ROLE-ACME-2020": [{ text: "20+ years", claims: ["CLM-TENURE-SOFTWARE-01"] }] } };
    const refused = await call("draft", "PUT", { revision: 1, draft: edit });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain("CLM-TENURE-SOFTWARE-01");
  });
});

test("draft summary: writes the headline, descriptor and Summary again as a new revision; the rest stays", async () => {
  let n = 0;
  const d = setup(async () => {
    n += 1;
    return { headline: `Engineer ${n}`, descriptor: "", summary: [{ text: `Summary ${n}.`, cites: ["CLM-GO-01"] }] };
  });
  await withServer(d, async (url) => {
    const call = (path: string, body: unknown) => fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method: "POST", body: JSON.stringify(body) });
    expect((await call("draft/summary", {})).status).toBe(404);
    const first = (await (await call("draft", {})).json()) as DraftView;
    expect([first.draft.headline, first.draft.summary[0]!.text]).toEqual(["Engineer 1", "Summary 1."]);
    expect((await call("draft/summary", { revision: 7 })).status).toBe(409);
    expect((await call("draft/summary", { model: "gpt" })).status).toBe(400);
    const again = (await (await call("draft/summary", { revision: 1 })).json()) as DraftView;
    expect(again.draft.revision).toBe(2);
    expect([again.draft.headline, again.draft.summary[0]!.text]).toEqual(["Engineer 2", "Summary 2."]);
    expect(again.draft.roles).toEqual(first.draft.roles);
  });
});

test("the CLI and API pass each task's effective settings to the model call", async () => {
  const d = { ...setup(undefined), judge: undefined };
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
  const summary = [{ text: "Builds internal Go services.", cites: ["CLM-GO-01"] }];
  const first = { headline: "Developer", descriptor: "Go", summary, supporting_cites: [], headline_cites: [] };
  const call = vi.spyOn(gap, "generateStructured").mockImplementation(async ({ kind, model, prompt, schema }) => {
    const lines = [...prompt.matchAll(/<line id="([^"]+)"/g)].map(([, id]) => ({ id, verdict: "supported", reason: "" }));
    const output = kind === "summary-writer" ? first : kind === "summary-editor" ? { summary } : { lines };
    return { output: schema.parse(output), model, mode: "local", usage: {} };
  });
  vi.stubEnv("CV_SUMMARY_MODEL", undefined);
  vi.stubEnv("REVIEW_MODEL", undefined);
  try {
    const cli = { out: vi.fn(), err: vi.fn() };
    expect(await runCv(["draft", "new", job.id], d, cli)).toBe(0);
    await withServer(d, async (url) => {
      const request = await fetch(`${url}/api/cv/jobs/${job.id}/draft/summary`, {
        method: "POST",
        body: JSON.stringify({ model: "claude-opus-5-5", effort: "medium" }),
      });
      expect(request.status).toBe(200);
      expect(await request.json()).toMatchObject({ draft: { revision: 2 } });
    });
    expect(await runCv(["review", job.id, "--effort", "low"], d, cli)).toBe(0);
    expect(call.mock.calls.map(([r]) => [r.kind, r.model, r.effort])).toEqual([
      ["summary-writer", "gpt-6.3-astra", "high"],
      ["summary-editor", "claude-sonnet-5-5", "low"],
      ["summary-writer", "claude-opus-5-5", "medium"],
      ["summary-editor", "claude-opus-5-5", "medium"],
      ["cv-judge", "gpt-6.2-sol", "low"],
    ]);
  } finally {
    call.mockRestore();
    vi.unstubAllEnvs();
  }
});

test("a headline the page could not save keeps the draft's own; an empty Summary sentence is dropped", async () => {
  const d = setup(writes({ headline: "**Bold** headline", descriptor: "x".repeat(200), summary: [{ text: "  ", cites: ["CLM-GO-01"] }] }));
  await withServer(d, async (url) => {
    const view = (await (await fetch(`${url}/api/cv/jobs/${job.id}/draft`, { method: "POST", body: "{}" })).json()) as DraftView;
    expect([view.draft.headline, view.draft.descriptor, view.draft.summary]).toEqual(["", "", []]);
  });
});

test("the editor uses selected evidence and preserves the writer's headline and descriptor", async () => {
  const first = {
    headline: "Developer", descriptor: "Go", headline_cites: [],
    summary: [{ text: "Writes Go services.", cites: ["CLM-GO-01"] }],
    supporting_cites: ["CLM-TENURE-SOFTWARE-01", "CLM-PRIVATE-01"],
  };
  const summary = [
    { text: "Software developer with 20+ years of experience.", cites: ["CLM-TENURE-SOFTWARE-01"] },
    ...first.summary,
  ];
  const call = vi.spyOn(gap, "generateStructured");
  try {
    const run = () => editSummaryText({ job, fit }, bank, { model: "claude-opus-5-5", effort: "medium" }, first);
    call.mockResolvedValueOnce({ output: { summary }, mode: "local", usage: {} });
    expect(await run()).toMatchObject({ headline: first.headline, descriptor: first.descriptor, summary });
    const request = call.mock.calls[0]![0];
    expect(request.kind).toBe("summary-editor");
    expect(JSON.parse(request.prompt).claims.map((c: { id: string }) => c.id)).toEqual(["CLM-GO-01", "CLM-TENURE-SOFTWARE-01"]);
    expect(request.prompt).not.toContain("CLM-PRIVATE-01");
    for (const invalid of [[], [{ text: "No evidence", cites: [] }], [{ text: "Private", cites: ["CLM-PRIVATE-01"] }]]) {
      call.mockResolvedValueOnce({ output: { summary: invalid }, mode: "local", usage: {} });
      await expect(run()).rejects.toThrow("No revision saved");
    }
  } finally {
    call.mockRestore();
  }
});
