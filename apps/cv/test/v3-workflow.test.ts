import { mkdirSync, cpSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { v2, readFits, writeFit, readVersionedBank, requireV2, v3, writeJob, writeSetup } from "@career/core";
import { checkSavedJob, checkCitations, defaultJobDeps, evaluationBank, loadGapBank, showJob } from "@career/gap-checker";
import { approveRevision, markSent, versionDownload } from "../src/lifecycle.ts";
import { createDraft, loadDraft, rewriteSummary, saveDraft } from "../src/draft.ts";
import { reviewSavedDraft } from "../src/review.ts";
import { exportedFile, exportSavedDraft } from "../src/export.ts";
import { draftEdit, runCv } from "../src/cli.ts";
import { fitView } from "../src/fit.ts";
import { locations, write } from "../src/v3/store.ts";
import { historicalV3, listHistory } from "../src/v3/history.ts";
import { activeWordings, extractSetups, extractWordings, setupPreview, setWordingUse, wordingBatch } from "../src/v3/material.ts";
import { approved, entity, fit, deps as fixtures, job as sampleJob } from "./helpers.ts";
import { draftNext } from "../src/next.ts";
import { decideLearn, listLearn } from "../src/learn.ts";
import { exactFacts, modelEvidence } from "../src/v3/evidence.ts";

const contribution = { id: "CONTRIBUTION-RETRY-REVIEW" };
const outcome = { id: "OUTCOME-DUPLICATE-DISPATCHES" };
const role = "ROLE-ACME-2024";
const text = "Reviewed duplicate dispatches and recommended a unique key for each request.";
const result = "The customer saw a fall from 18 to 3 duplicates per week after both changes.";
const job = { ...sampleJob, requirements: [{ id: "R1", requirement: "Review retry policies.", need: "must" as const }],
  posting: "Consultant to review distributed systems and advise on retry policies." };
const date = "2026-12-18";

function rehearsal() {
  const root = mkdtempSync(join(tmpdir(), "v3-cv-"));
  const bankDir = join(root, "bank");
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v3"), bankDir, { recursive: true });
  vi.stubEnv("CAREER_DATA", root);
  vi.stubEnv("BANK_PATH", "");
  const bank = () => v3.readBankV3(bankDir);
  const change = (input: unknown) => v3.applyProposal(bankDir, input, v3.previewProposal(bankDir, input).token, true);
  const captured: unknown[] = [];
  const d = {
    ...fixtures(), ...defaultJobDeps, today: () => date,
    cvsDir: () => join(root, "cvs"), readSelectedBank: () => readVersionedBank(bankDir),
    gapBank: (snapshot: v3.Snapshot) => evaluationBank(snapshot),
    loadBank: () => loadGapBank(bankDir),
    generate: async (b: ReturnType<typeof loadGapBank>) => {
      const evidence = b.facts!.find(f => f.citation.id === contribution.id && f.external.field === "body")!;
      return checkCitations({ postingFound: true, summary: "Review", fewRequirements: true, context: [],
        requirements: [{ requirement: "Review retry policies.", kind: "must", reasoning: "Relevant review.",
          verdict: "strong", claimIds: [evidence.label] }] }, b);
    },
    v3Model: async <S extends import("zod").ZodType>(input: Parameters<NonNullable<ReturnType<typeof fixtures>["v3Model"]>>[0] & { schema: S }) => {
      const data = JSON.parse(input.prompt);
      captured.push(data);
      if (data.lines?.[0]?.id) return { output: input.schema.parse({ lines: data.lines.map((l: { id: string; text: string }) =>
        ({ id: l.id, verdict: l.text.startsWith("Implemented") ? "adds" : "supported", reason: "Check attribution" })) }), mode: "local" as const, model: input.model, usage: {} };
      if (data.summary) return { output: input.schema.parse({ summary: data.summary }), mode: "local" as const, model: input.model, usage: {} };
      const fact = data.evidence.find((e: { kind: string; field: string }) => e.kind === "contribution" && e.field === "body");
      const title = data.evidence.find((e: { kind: string; field: string }) => e.kind === "role" && e.field === "title");
      return { output: input.schema.parse({ headline: { text: "Software Consultant", cites: [title.label] },
        descriptor: { text: "", cites: [] }, summary: [{ text, cites: [fact.label] }] }), mode: "local" as const, model: input.model, usage: {} };
    },
  };
  writeJob(job, d.jobsDir());
  const wording = { id: "WORDING-REVIEW", text, citations: [contribution], section: "experience" as const, role };
  const approveWordings = (items: unknown[]) => {
    const preview = wordingBatch(items, bank(), d);
    if (!("token" in preview)) throw new Error();
    return wordingBatch(items, bank(), d, preview.token);
  };
  approveWordings([wording]);
  return { root, bank, bankDir, change, captured, d, wording, approveWordings };
}
afterEach(() => vi.unstubAllEnvs());

test("a stale v3 fit shows the facts still in the bank and marks only the removed ones", async () => {
  const { root, d } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  const saved = readFits(join(root, "fits/v3")).find((f) => f.job === job.id)!;
  const changed = { ...saved, staleEvidence: true, lines: saved.lines.map((l) => ({ ...l, citations:
    [contribution, { id: "CONTRIBUTION-GONE" }, { id: "PERSON", path: "education.gone.course" }] })) };
  const view = fitView(job, changed, [], d.loadBank());
  expect(view.stale).toBe(true);
  expect(view.rows[0]!.claims).toEqual([
    { id: contribution.id, text: expect.stringContaining("recommended") },
    { id: "CONTRIBUTION-GONE", missing: true },
    { id: "PERSON.education.gone.course", missing: true },
  ]);
  expect(view.cvClaims.map((c) => c.id)).toEqual([contribution.id]);
});

test("agent Draft, Summary, Review, approval, immutable export and sent history use the v3 data root", async () => {
  const { root, d, bank, bankDir, change, captured } = rehearsal();
  await expect(createDraft(job.id, { skeleton: true }, d)).rejects.toThrow(/fresh Fit/);
  await checkSavedJob({ job: job.id }, d);
  let view = await createDraft(job.id, { skeleton: true, relocation: true }, d);
  expect(view.draft.roles[0]?.bullets).toEqual([]);
  expect(view.claims["PERSON.education.dispatch_course.course"]?.citation).toEqual({ id: "PERSON", path: "education.dispatch_course.course" });
  const edit = draftEdit(view);
  edit.draft.roles[role] = [{ text, claims: [contribution.id] }];
  view = saveDraft(job.id, edit, d);
  view = await rewriteSummary(job.id, { revision: view.draft.revision }, d);
  expect(view.draft.headlineCitations).toEqual([role + ".title"]);
  expect(JSON.stringify(captured)).not.toMatch(/Alex Example|Example Parcel Co|18 to 3|CONTRIBUTION-|ROLE-/);
  const review = await reviewSavedDraft(job.id, { revision: view.draft.revision }, d);
  expect(review.code).toEqual([]);
  expect(review.result).toBe("clean");
  const extra = {
    frontmatter: { id: "PERSPECTIVE-ADDITIONAL", kind: "perspective", type: "principle", sources: ["SOURCE-DISPATCH-INTERVIEW"] },
    body: "Prefer to document operational ownership.",
  };
  change({ create: [extra] });
  expect(showJob(job.id).fit?.stale).toBe(true);
  expect(draftNext(loadDraft(job.id, d)!).step).toBe("approve");
  const revision = view.draft.revision;
  await approveRevision(job.id, { revision, template: "ats" }, d);
  const history = historicalV3(job.id, revision, d);
  expect(history.commit).toBeUndefined();
  expect(history.historical.render).not.toContain("## Skills");
  expect(history.historical.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ citation: contribution, value: expect.stringContaining("recommended") })]));
  await exportSavedDraft(job.id, { revision, template: "ats" }, d);
  const pdf = versionDownload(job.id, revision, "pdf", d);
  const saved = readFileSync(pdf.path);
  writeFileSync(pdf.path, "changed");
  expect(() => markSent(job.id, { revision }, d)).toThrow(/differs/);
  writeFileSync(pdf.path, saved);
  const update = v3.unstamped(bank().knowledge.get(contribution.id));
  update.body += " The audit lasted two days.";
  change({ update: [update] });
  await checkSavedJob({ job: job.id }, d);
  expect(loadDraft(job.id, d)?.reviewStale).toBe(true);
  expect(markSent(job.id, { revision }, d).sent).toBe(date);
  renameSync(bankDir, join(root, "offline"));
  expect(readFileSync(versionDownload(job.id, revision, "pdf", d).path)).toEqual(saved);
  expect(historicalV3(job.id, revision, d).digest).toBe(history.digest);
});

test("generic Setup uses its Wordings; evidence changes block the first export", async () => {
  const { d, bank, change } = rehearsal();
  const setup = { id: "SETUP-CONSULTING", title: "Consulting", headline: "Software Consultant",
    headlineCitations: [{ id: role, path: "title" }], wordings: ["WORDING-REVIEW"] };
  const preview = setupPreview(setup, bank(), d);
  if (!("token" in preview)) throw new Error();
  setupPreview(setup, bank(), d, preview.token);
  const view = await createDraft(setup.id, {}, d);
  expect(view.draft.roles[0]?.bullets).toEqual([{ text, claims: [contribution.id] }]);
  expect((await reviewSavedDraft(setup.id, {}, d)).code).toEqual([]);
  await approveRevision(setup.id, { revision: 1 }, d);
  const item = v3.unstamped(bank().knowledge.get(contribution.id));
  item.body += " I delivered the findings in writing.";
  change({ update: [item] });
  await expect(exportSavedDraft(setup.id, { revision: 1 }, d)).rejects.toThrow(/support|evidence/i);
  expect(historicalV3(setup.id, 1, d).version.draft.roles[0]?.bullets[0]?.text).toBe(text);
});

test("a fact the user adds to a Draft is judged and exported without a permission step", async () => {
  const { d, captured, approveWordings } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  const initial = await createDraft(job.id, {}, d);
  expect(initial.draft.roles[0]?.bullets[0]?.text).toBe(text);
  approveWordings([{ id: "WORDING-OUTCOME", text: result, citations: [outcome], section: "experience", role }]);
  const withResult = () => {
    const edit = draftEdit(loadDraft(job.id, d)!);
    edit.draft.roles[role]!.push({ text: result, claims: [outcome.id] });
    return edit;
  };
  expect(() => saveDraft(job.id, withResult(), d)).toThrow(/Add it explicitly/);
  expect(await runCv(["claim", "add", job.id, outcome.id, "--revision", "1", "--confirmed-by-user"], d, { out: () => {}, err: () => {} })).toBe(0);
  const revision = saveDraft(job.id, withResult(), d).draft.revision;
  expect((await reviewSavedDraft(job.id, { revision }, d)).code).toEqual([]);
  expect(JSON.stringify(captured.at(-1))).toContain("18 to 3");
  expect(JSON.stringify(captured.at(-1))).not.toMatch(/Alex Example|OUTCOME-/);
  await approveRevision(job.id, { revision, template: "ats" }, d);
  await exportSavedDraft(job.id, { revision }, d);
});

test("v2 extraction preserves approval evidence, requires a fresh v3 review and has no runtime archive dependency", () => {
  const { root, d, bank } = rehearsal();
  const archive = join(root, "legacy");
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2"), archive, { recursive: true });
  const old = requireV2(archive);
  const extracted = extractWordings(old, {
    "CLM-ACME-API-01": [contribution, outcome],
    "CLM-ACME-TITLE-01": [{ id: role, path: "title" }, { id: role, path: "when.from" }],
  }, bank());
  expect(extracted.find(x => x.proposal.original.claim === "CLM-ACME-API-01")).toMatchObject({
    approvalVerified: true, status: "Review split or competing replacements",
    proposal: { original: { stamp: "e10145d759a0" }, text: "Built about 12 internal APIs" },
  });
  expect(extracted.find(x => x.proposal.original.claim === "CLM-SKILL-GO-01")?.status).toBe("Missing replacement evidence");
  expect(activeWordings(bank(), d).map(w => w.id)).toEqual(["WORDING-REVIEW"]);
  const cvs = join(root, "legacy-cvs");
  const setupFile = writeSetup({ id: "SETUP-LEGACY", title: "Consulting", headline: "Consultant", descriptor: "",
    default: false, claims: ["CLM-ACME-API-01"], notes: "" }, cvs);
  const original = readFileSync(setupFile);
  const [setup] = extractSetups(cvs, { "CLM-ACME-API-01": ["WORDING-REVIEW", "WORDING-UNAVAILABLE"] }, d, bank());
  expect(setup?.pending).toEqual(["CLM-ACME-API-01"]);
  expect(setup?.proposed.wordings).toEqual([]);
  expect(readFileSync(setupFile)).toEqual(original);
  renameSync(archive, join(root, "offline-legacy"));
  expect(activeWordings(bank(), d).map(w => w.id)).toEqual(["WORDING-REVIEW"]);
});

test("Learn can approve or decline repeated edits without bank writes", async () => {
  const { d, bankDir, bank, change: updateBank, approveWordings } = rehearsal();
  const project = "PROJECT-PERSONAL";
  updateBank({ create: [{ frontmatter: { id: project, kind: "project", name: "Retry notebook",
    sources: ["SOURCE-DISPATCH-INTERVIEW"] }, body: "Built a retry notebook." }] });
  approveWordings([{ id: "WORDING-NOTEBOOK", section: "projects", project, text: "Built a retry notebook.",
    citations: [{ id: project, path: "body" }] }]);
  const original = v3.fingerprint(bankDir);
  const newText = "Investigated repeated dispatches and recommended per-request keys.";
  for (const id of ["JOB-SYNTHETIC-FIRST", "JOB-SYNTHETIC-SECOND"]) {
    writeJob({ ...job, id }, d.jobsDir());
    await checkSavedJob({ job: id }, d);
    const view = await createDraft(id, { skeleton: true }, d);
    const edit = draftEdit(view);
    edit.draft.roles[role] = [{ text, claims: [contribution.id] }];
    edit.draft.projects = [{ name: "Retry notebook", dates: "", claims: [project + ".name"],
      bullets: [{ text: "Built a retry notebook.", claims: [project] }] }];
    const drafted = saveDraft(id, edit, d);
    const change = draftEdit(drafted);
    change.draft.projects![0]!.bullets[0]!.text = "Created a retry notebook.";
    change.draft.roles[role] = [{ text: newText, claims: [contribution.id] }];
    saveDraft(id, change, d);
    await reviewSavedDraft(id, { revision: 3 }, d);
    await approveRevision(id, { revision: 3 }, d);
    await exportSavedDraft(id, { revision: 3 }, d);
    markSent(id, { revision: 3 }, d);
  }
  const notebook = listLearn(d).proposals.find(p => p.value === "Created a retry notebook.")!;
  decideLearn(notebook.id, "accept", d);
  expect(activeWordings(bank(), d).find(w => w.text === notebook.value)?.project).toBe(project);
  const [proposal] = listLearn(d).proposals;
  expect(proposal?.value).toBe(newText);
  decideLearn(proposal!.id, "accept", d);
  expect(activeWordings(bank(), d).some(w => w.text === newText)).toBe(true);
  expect(listLearn(d).proposals).toEqual([]);
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, { skeleton: true }, d);
  const updated = draftEdit(loadDraft(job.id, d)!);
  updated.draft.roles[role] = [{ text: newText, claims: [contribution.id] }];
  const saved = saveDraft(job.id, updated, d);
  const extra = draftEdit(saved);
  extra.draft.roles[role]!.push({ text: "Implemented retries.", claims: [contribution.id] });
  expect(() => saveDraft(job.id, extra, d)).toThrow(/approved Wordings/);
  expect((await reviewSavedDraft(job.id, { revision: 2 }, d)).judged).toBe(1);
  expect(() => decideLearn(proposal!.id, "decline", d)).toThrow(/changed/);
  expect(v3.fingerprint(bankDir)).toBe(original);
});

test("switching bank versions keeps active Drafts and approvals in their own stores", async () => {
  const { root, d, bankDir } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, { skeleton: true }, d);
  expect(loadDraft(job.id, d)?.v3).toBe(true);
  renameSync(bankDir, join(root, "offline-v3"));
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2"), bankDir, { recursive: true });
  expect(loadDraft(job.id, d)).toBeUndefined();
  renameSync(bankDir, join(root, "offline-v2"));
  renameSync(join(root, "offline-v3"), bankDir);
  expect(loadDraft(job.id, d)?.v3).toBe(true);
  const file = join(bankDir, "bank.md");
  writeFileSync(file, "---\nformat: evidence-bank/99\n---\n");
  expect(() => loadDraft(job.id, d)).toThrow(/format/);
});

test("records an exact synthetic data commit while unrelated untracked files stay outside the evidence record", async () => {
  const { root, d } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  const view = await createDraft(job.id, { skeleton: true }, d);
  const edit = draftEdit(view);
  edit.draft.roles[role] = [{ text, claims: [contribution.id] }];
  saveDraft(job.id, edit, d);
  await reviewSavedDraft(job.id, { revision: 2 }, d);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("add", "bank", "jobs", "cvs");
  git("-c", "user.name=Alex Example", "-c", "user.email=synthetic@users.noreply.github.com", "commit", "-qm", "Synthetic CV evidence");
  const commit = git("rev-parse", "HEAD");
  writeFileSync(join(root, "unrelated.txt"), "A separate note.");
  await approveRevision(job.id, { revision: 2 }, d);
  expect(historicalV3(job.id, 2, d).commit).toBe(commit);
});

test("inherited alternative Roles need an explicit placement on the approved Wording", async () => {
  const { d, bank, change, approveWordings } = rehearsal();
  const graph = bank();
  const facts = exactFacts(graph, [contribution, { id: "PROJECT-RETRY-AUDIT", path: "name" }, { id: "PRODUCT-PARCEL-QUEUE", path: "name" }]);
  const rows = modelEvidence(graph, facts);
  const projected = rows.map(r => r.fact);
  expect(projected[0]?.routes).toContainEqual({ name: "product", status: "resolved", paths: [[expect.any(String), expect.any(String), projected[2]?.group]] });
  expect(JSON.stringify(projected)).not.toMatch(/ENGAGEMENT-DISPATCH|Example Parcel Co|PROJECT-RETRY-AUDIT/);
  const second = v3.unstamped(bank().knowledge.get(role));
  second.frontmatter.id = "ROLE-NORTHWIND-2024";
  second.frontmatter.employer = "Northwind";
  const project = v3.unstamped(bank().knowledge.get("PROJECT-RETRY-AUDIT"));
  project.frontmatter.roles = [role, "ROLE-NORTHWIND-2024"];
  delete project.frontmatter.engagements;
  change({ create: [second], update: [project] });
  approveWordings([{ id: "WORDING-REVIEW", text, citations: [contribution], section: "experience" }]);
  await checkSavedJob({ job: job.id }, d);
  await expect(createDraft(job.id, {}, d)).rejects.toThrow(/Role/);
  const view = await createDraft(job.id, { skeleton: true }, d);
  const edit = draftEdit(view);
  edit.draft.roles[role] = [{ text, claims: [contribution.id] }];
  const drafted = saveDraft(job.id, edit, d);
  expect((await reviewSavedDraft(job.id, { revision: drafted.draft.revision }, d)).code)
    .toEqual(expect.arrayContaining([expect.objectContaining({ code: "role-heading", message: expect.stringContaining("ambiguous") })]));
  approveWordings([{ id: "WORDING-REVIEW", text, citations: [contribution], section: "experience", role }]);
  expect((await reviewSavedDraft(job.id, { revision: drafted.draft.revision }, d)).code).toEqual([]);
});

test("approved implementation claims still reach the Judge", async () => {
  const { d, wording, approveWordings } = rehearsal();
  const overclaim = "Implemented a retry policy.";
  approveWordings([{ ...wording, text: overclaim }]);
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, {}, d);
  const review = await reviewSavedDraft(job.id, { revision: 1 }, d);
  expect(review.judge[0]?.text).toBe(overclaim);
  expect(review.result).toBe("blocked");
});

test("single-citation import requires a resolved choice and fresh, verified archive evidence", async () => {
  const { root, d, bank } = rehearsal();
  const archive = join(root, "legacy");
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2"), archive, { recursive: true });
  const old = requireV2(archive);
  const item = extractWordings(old, { "CLM-ACME-API-01": [contribution, outcome] }, bank())
    .find(x => x.proposal.original.claim === "CLM-ACME-API-01")!.proposal;
  const preview = (value: unknown, token?: string) => wordingBatch([value], bank(), d, token, old);
  expect(() => preview(item)).toThrow(/one replacement/);
  const resolved = { ...item, citations: [contribution] };
  expect(() => preview({ ...resolved, original: { ...item.original, statement: "Altered" } })).toThrow(/archive/);
  const result = preview(resolved);
  if (!("token" in result)) throw new Error();
  expect(() => preview({ ...resolved, citations: [outcome] }, result.token)).toThrow(/changed/);
  preview(resolved, result.token);
  renameSync(archive, join(root, "offline"));
  expect(activeWordings(bank(), d).find(w => w.id === item.id)).toMatchObject({ approvalVerified: true });
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, {}, d);
  expect((await reviewSavedDraft(job.id, { revision: 1 }, d)).result).toBe("blocked");
});

test("reclaims a dead lock and respects an active writer", () => {
  const { root } = rehearsal();
  const path = join(root, "example.json");
  writeFileSync(path + ".lock", "2147483647");
  write(path, 1, { previous: undefined });
  writeFileSync(path + ".lock", String(process.pid));
  expect(() => write(path, 2, { previous: 1 })).toThrow(/publishing/);
});

test("a v2 export survives switching, downloading and marking sent with colliding application names", async () => {
  const { d } = rehearsal();
  const legacy = { ...fixtures(), cvsDir: d.cvsDir, jobsDir: d.jobsDir };
  writeFit(fit, legacy.fitsDir());
  await createDraft(job.id, {}, legacy);
  await reviewSavedDraft(job.id, { revision: 1 }, legacy);
  await approveRevision(job.id, { revision: 1 }, legacy);
  await exportSavedDraft(job.id, {}, legacy);
  const original = exportedFile(job.id, "pdf", legacy);
  const bytes = readFileSync(original.path);
  expect(readFileSync(exportedFile(job.id, "pdf", d).path)).toEqual(bytes);
  expect(readFileSync(versionDownload(job.id, 1, "pdf", d).path)).toEqual(bytes);
  const folder = join(d.applicationsDir!(), "acme");
  mkdirSync(folder, { recursive: true });
  const collision = join(folder, original.name.replace(".pdf", "_r1.pdf"));
  writeFileSync(join(folder, original.name), "other");
  writeFileSync(collision, "v3");
  markSent(job.id, { revision: 1, application: "acme" }, d);
  expect(readFileSync(collision, "utf8")).toBe("v3");
  expect(readFileSync(versionDownload(job.id, 1, "pdf", d, "v2").path)).toEqual(bytes);
  const offline = { ...d, readSelectedBank: () => { throw new Error("offline"); } };
  expect(readFileSync(versionDownload(job.id, 1, "pdf", offline).path)).toEqual(bytes);
});

test("concurrent exports publish one archive and damage stays local to a Revision", async () => {
  const { d } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, {}, d);
  await reviewSavedDraft(job.id, { revision: 1 }, d);
  await approveRevision(job.id, { revision: 1 }, d);
  await expect(createDraft(job.id, { replace: true }, d)).rejects.toThrow(/changed/);
  const results = await Promise.allSettled([exportSavedDraft(job.id, {}, d), exportSavedDraft(job.id, {}, d)]);
  expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1);
  const folder = join(d.applicationsDir!(), "acme");
  mkdirSync(folder, { recursive: true });
  await exportSavedDraft(job.id, {}, d);
  expect(readFileSync(join(folder, exportedFile(job.id, "pdf", d).name.replace("_r1.", "."))))
    .toEqual(readFileSync(exportedFile(job.id, "pdf", d).path));
  writeFileSync(join(locations(d).revision(job.id, 1), "export", "export.json"), "{");
  expect(loadDraft(job.id, d)?.exportBlocked).toMatch(/damaged/);
  expect(listHistory(job.id, d)).toContainEqual(expect.objectContaining({ damaged: true, revision: 1 }));
});

test("import binds each complementary citation to a reviewed part of the original Wording", () => {
  const { d, bank, change } = rehearsal();
  const claim = "CLM-ACME-RESULT";
  const first = "Reviewed duplicate dispatches";
  const second = "the customer changed its retry schedule";
  const line = first + " and " + second + ".";
  const old = new v2.BankV2("/archive", undefined, [
    entity(claim, "claim", { ...approved(line, [line]), visibility: "public_cv", checked: date, type: "experience" }),
  ], []);
  const [entry] = extractWordings(old, { [claim]: [contribution, outcome, { id: role, path: "title" }] }, bank());
  const item = entry!.proposal;
  const preview = (value: unknown, token?: string) => wordingBatch([value], bank(), d, token, old);
  expect(() => preview(item)).toThrow(/one replacement/);
  const a = { citation: contribution, excerpt: first };
  const b = { citation: outcome, excerpt: second };
  const resolved = { ...item, citations: [contribution, outcome], complementary: [a, b] };
  const result = preview(resolved);
  if (!("token" in result)) throw new Error();
  for (const complementary of [[a], [a, a], [a, { ...b, excerpt: "Invented" }], [a, { ...b, excerpt: first }]])
    expect(() => preview({ ...resolved, complementary })).toThrow();
  expect(() => preview({ ...resolved, citations: item.citations })).toThrow();
  expect(() => preview({ ...resolved, complementary: [a, { ...b, excerpt: "retry schedule" }] }, result.token)).toThrow(/changed/);
  expect(() => preview({ ...resolved, original: { ...item.original, stamp: "fake" } })).toThrow(/archive/);
  expect(activeWordings(bank(), d).some(w => w.id === item.id)).toBe(false);
  preview(resolved, result.token);
  const imported = () => activeWordings(bank(), d).find(w => w.id === item.id);
  expect(imported()).toMatchObject({ ...resolved, approvalVerified: true });
  const fact = v3.unstamped(bank().knowledge.get(outcome.id));
  fact.body += " A later audit was inconclusive.";
  change({ update: [fact] });
  expect(imported()).toBeUndefined();
});

test("experience needs an exact approved Summary, still reaches the Judge and expires with its dates", async () => {
  const { d, bank, change, captured, approveWordings } = rehearsal();
  const citations = ["when.from", "when.to", "title"].map(path => ({ id: role, path }));
  const item = { id: "WORDING-DURATION", text: "2+ years of consulting", citations, section: "summary",
    experience: { method: "calendar", asOf: "2025-12" } };
  expect(() => approveWordings([{ ...item, text: "over 2 years of consulting" }])).toThrow(/experience/);
  expect(() => approveWordings([{ ...item, experience: { ...item.experience, asOf: "2025-11" } }])).toThrow(/experience/);
  approveWordings([item]);
  await checkSavedJob({ job: job.id }, d);
  let view = await createDraft(job.id, { skeleton: true }, d);
  const review = async (text: string) => {
    const edit = draftEdit(view);
    edit.draft.summary = [{ text, claims: citations.map(c => c.id + "." + c.path) }];
    view = saveDraft(job.id, edit, d);
    return reviewSavedDraft(job.id, { revision: view.draft.revision }, d);
  };
  expect((await review(item.text)).code).toEqual([]);
  expect(JSON.stringify(captured)).toContain('"months":24');
  expect((await review("3+ years of consulting")).code).toContainEqual(expect.objectContaining({ code: "number" }));
  const updated = v3.unstamped(bank().knowledge.get(role));
  change({ update: [{ ...updated, frontmatter: { ...updated.frontmatter, when: { from: "2024-02", to: "2025-12" } } }] });
  expect(activeWordings(bank(), d).some(w => w.id === item.id)).toBe(false);
});

test("each Wording says which CVs it fits, apart from its approval", async () => {
  const { d, bank, wording } = rehearsal();
  const setup = { id: "SETUP-CONSULTING", title: "Consulting", wordings: [wording.id] };
  const save = () => setupPreview(setup, bank(), d, (setupPreview(setup, bank(), d) as { token: string }).token);
  save();
  expect(() => setWordingUse("WORDING-UNKNOWN", "job", bank(), d)).toThrow(/Wording/);
  expect(() => setWordingUse(wording.id, "interview", bank(), d)).toThrow(/any, job or none/);
  setWordingUse(wording.id, "job", bank(), d);
  expect(activeWordings(bank(), d)).toHaveLength(1);
  expect(save).toThrow(/job CVs/);
  await expect(createDraft(setup.id, {}, d)).rejects.toThrow(/Setup Wording/);
  await checkSavedJob({ job: job.id }, d);
  expect((await createDraft(job.id, {}, d)).draft.roles[0]?.bullets).toHaveLength(1);
  setWordingUse(wording.id, "none", bank(), d);
  expect((await reviewSavedDraft(job.id, { revision: 1 }, d)).code).toContainEqual(expect.objectContaining({ code: "not-public" }));
  expect((await createDraft(job.id, { replace: true, revision: 1 }, d)).draft.roles[0]?.bullets).toEqual([]);
});

test("a Wording approval ends when its fact changes", () => {
  const { d, bank, change, wording } = rehearsal();
  const active = () => activeWordings(bank(), d).map(w => w.id);
  const fact = v3.unstamped(bank().knowledge.get(contribution.id));
  expect(active()).toEqual([wording.id]);
  fact.body += " The audit lasted two days.";
  change({ update: [fact] });
  expect(active()).toEqual([]);
});

test("contact details print on every CV and never reach a model", async () => {
  const { d, bank, change, captured } = rehearsal();
  const email = { text: "alex@example.com", claims: ["PERSON.contacts.email.value"] };
  const person = v3.unstamped(bank().knowledge.get("PERSON"));
  person.frontmatter.contacts = { email: { channel: "email", value: email.text } };
  change({ update: [person] });
  const setup = { id: "SETUP-CONSULTING", title: "Consulting", wordings: ["WORDING-REVIEW"] };
  setupPreview(setup, bank(), d, (setupPreview(setup, bank(), d) as { token: string }).token);
  await checkSavedJob({ job: job.id }, d);
  for (const target of [setup.id, job.id]) {
    const view = await createDraft(target, {}, d);
    expect(view.draft.header).toContainEqual(email);
    expect((await reviewSavedDraft(target, { revision: 1 }, d)).code).toEqual([]);
  }
  const edit = draftEdit(loadDraft(job.id, d)!);
  edit.draft.header = edit.draft.header.filter(l => l.text !== email.text);
  edit.draft.summary = [{ text: "Write to alex@example.com about consulting.", claims: email.claims }];
  const { revision } = saveDraft(job.id, edit, d).draft;
  const calls = captured.length;
  expect((await reviewSavedDraft(job.id, { revision }, d)).code).toContainEqual(expect.objectContaining({ at: "summary.0", message: expect.stringContaining("contact details") }));
  expect(captured).toHaveLength(calls);
  expect(JSON.stringify(captured)).not.toMatch(/alex@example|Alex Example/);
});

test("a Summary may name a Project only when a line of the CV comes from it", async () => {
  const { d, change, captured } = rehearsal();
  change({ create: [{ frontmatter: { id: "PROJECT-OTHER", kind: "project", name: "External town prototype", roles: [role],
    sources: ["SOURCE-DISPATCH-INTERVIEW"] }, body: "Built a retry prototype outside the product." }] });
  await checkSavedJob({ job: job.id }, d);
  let view = await createDraft(job.id, { skeleton: true }, d);
  const edit = draftEdit(view);
  edit.draft.roles[role] = [{ text, claims: [contribution.id] }];
  view = saveDraft(job.id, edit, d);
  expect(view.claims["PROJECT-RETRY-AUDIT.name"]?.summary).toBe(true);
  expect(view.claims["PROJECT-OTHER.name"]?.summary).toBeUndefined();
  await rewriteSummary(job.id, { revision: view.draft.revision }, d);
  expect(JSON.stringify(captured)).toContain("Parcel");
  expect(JSON.stringify(captured)).not.toMatch(/External town prototype|outside the product/);
});
