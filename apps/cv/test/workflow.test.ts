import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { readFit, v3, writeJob } from "@career/core";
import { checkSavedJob, showJob } from "@career/gap-checker";
import { versionDownload } from "../src/lifecycle.ts";
import { createDraft, loadDraft, rewriteSummary, saveDraft } from "../src/draft.ts";
import { exportedFile } from "../src/export.ts";
import { draftEdit } from "../src/cli.ts";
import { fitView } from "../src/fit.ts";
import { draftNext } from "../src/next.ts";
import { exactFacts, modelEvidence } from "../src/v3/evidence.ts";
import { approvedRevision, approveRevision, exportSavedDraft, listHistory, markSent } from "../src/v3/history.ts";
import { decideLearn, listLearn } from "../src/v3/learn.ts";
import { activeWordings, setupPreview, setWordingUse } from "../src/v3/material.ts";
import { reviewSavedDraft } from "../src/v3/models.ts";
import { locations, write } from "../src/v3/store.ts";
import { approveWordings as approveBatch, changeBank, contribution as contributionId, cv, date, deps, job, outcome as outcomeId,
  result, role, SENT_CVS, text, wording } from "./helpers.ts";

const contribution = { id: contributionId };
const outcome = { id: outcomeId };

function rehearsal() {
  const d = deps();
  const { root, bankDir, calls: captured } = d;
  vi.stubEnv("CAREER_DATA", root);
  vi.stubEnv("BANK_PATH", "");
  writeJob(job, d.jobsDir());
  const approveWordings = (items: unknown[]) => approveBatch(items, d);
  approveWordings([wording]);
  return { root, bank: d.readBank, bankDir, change: (input: unknown) => changeBank(bankDir, input), captured, d, wording, approveWordings };
}
afterEach(() => vi.unstubAllEnvs());

test("a stale fit shows the facts still in the bank and marks only the removed ones", async () => {
  const { root, d } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  const saved = readFit(job.id, d.fitsDir())!;
  const changed = { ...saved, staleEvidence: true, lines: saved.lines.map((l) => ({ ...l, citations:
    [contribution, { id: "CONTRIBUTION-GONE" }, { id: "PERSON", path: "education.gone.course" }] })) };
  const view = fitView(job, changed, [], await d.loadBank());
  expect(view.stale).toBe(true);
  expect(view.rows[0]!.claims).toEqual([
    { id: contribution.id, text: expect.stringContaining("recommended") },
    { id: "CONTRIBUTION-GONE", missing: true },
    { id: "PERSON.education.gone.course", missing: true },
  ]);
  expect(view.cvClaims.map((c) => c.id)).toEqual([contribution.id]);
});

test("agent Draft, Summary, Review, approval, immutable export and sent history live under one data root", async () => {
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
  const history = approvedRevision(job.id, revision, d);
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
  expect(approvedRevision(job.id, revision, d).digest).toBe(history.digest);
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
  expect(approvedRevision(setup.id, 1, d).version.draft.roles[0]?.bullets[0]?.text).toBe(text);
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
  expect((await cv(d, "claim", "add", job.id, outcome.id, "--revision", "1", "--confirmed-by-user")).code).toBe(0);
  const revision = saveDraft(job.id, withResult(), d).draft.revision;
  expect((await reviewSavedDraft(job.id, { revision }, d)).code).toEqual([]);
  expect(JSON.stringify(captured.at(-1)?.input)).toContain("18 to 3");
  expect(JSON.stringify(captured.at(-1)?.input)).not.toMatch(/Alex Example|OUTCOME-/);
  await approveRevision(job.id, { revision, template: "ats" }, d);
  await exportSavedDraft(job.id, { revision }, d);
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
  expect(approvedRevision(job.id, 2, d).commit).toBe(commit);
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

test("reclaims a dead lock and respects an active writer", () => {
  const { root } = rehearsal();
  const path = join(root, "example.json");
  writeFileSync(path + ".lock", "2147483647");
  write(path, 1, { previous: undefined });
  writeFileSync(path + ".lock", String(process.pid));
  expect(() => write(path, 2, { previous: 1 })).toThrow(/publishing/);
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

test("a CV sent before the current bank format stays listed and downloadable, without the bank", async () => {
  const { root, d, bankDir } = rehearsal();
  const versions = join(d.cvsDir(), "versions");
  cpSync(join(SENT_CVS, "versions"), versions, { recursive: true });
  for (const format of ["docx", "pdf"]) writeFileSync(join(versions, "CV-ACME-LEAD-r3." + format), "sent " + format);
  await checkSavedJob({ job: job.id }, d);
  await createDraft(job.id, { skeleton: true }, d);
  // An earlier sent CV is history only: it is no version of the new draft.
  expect(loadDraft(job.id, d)!.versions).toEqual([]);
  renameSync(bankDir, join(root, "offline"));
  expect(listHistory(job.id, d)).toEqual([expect.objectContaining({ legacy: true, revision: 3, sent: "2026-11-19", application: "acme" })]);
  const sent = (legacy?: boolean) => readFileSync(versionDownload(job.id, 3, "pdf", d, legacy).path, "utf8");
  expect([sent(), sent(true)]).toEqual(["sent pdf", "sent pdf"]);
  expect(versionDownload(job.id, 3, "docx", d).name).toBe("Alex_Example_Acme_Lead_CV_r3.docx");
  expect(() => versionDownload(job.id, 2, "pdf", d)).toThrow(/no saved export/);
  // A current export with the same number wins unless the earlier file is asked for.
  renameSync(join(root, "offline"), bankDir);
  const draft = () => draftEdit(loadDraft(job.id, d)!);
  for (const line of [text, text]) {
    const edit = draft();
    edit.draft.roles[role] = [{ text: line, claims: [contribution.id] }];
    saveDraft(job.id, edit, d);
  }
  await reviewSavedDraft(job.id, { revision: 3 }, d);
  await approveRevision(job.id, { revision: 3 }, d);
  await exportSavedDraft(job.id, {}, d);
  expect(sent()).toContain(text);
  expect(sent(true)).toBe("sent pdf");
  expect(listHistory(job.id, d)).toHaveLength(2);
  expect(readFileSync(join(versions, "CV-ACME-LEAD-r3.pdf"), "utf8")).toBe("sent pdf");
});

test("every CV action stops on a bank of another format and writes nothing", async () => {
  const { d, bankDir } = rehearsal();
  await checkSavedJob({ job: job.id }, d);
  writeFileSync(join(bankDir, "bank.md"), "---\nformat: evidence-bank/2\n---\n");
  await expect(createDraft(job.id, { skeleton: true }, d)).rejects.toThrow(/format/);
  expect(() => loadDraft(job.id, d)).toThrow(/format/);
  expect(existsSync(locations(d).draft(job.id))).toBe(false);
});
