import { cpSync, mkdtempSync, readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { v2, dataStatus, initDataFolder, loadGuardTerms, readFit, readGaps, requireV2, saveJob, v3, writeFit } from "@career/core";
import { browse, maintainRecord } from "../../../apps/evidence-bank/src/records.ts";
import { Records } from "../../../apps/evidence-bank/src/client/Records.tsx";
import { defaultCvDeps, loadJobView } from "../../../apps/cv/src/api.ts";
import { packForRowId } from "../../../apps/applications/src/prep.ts";
import { checkCitations, checkGaps, checkSavedJob, defaultJobDeps, loadGapBank, renderBank, setRequirements, showJob, type JobDeps } from "../src/index.ts";

const posting = "Software Consultant. Experience reviewing distributed systems and retry policies required.";
const fixture = (n: number) => join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v" + n);
function setup() {
  const root = mkdtempSync(join(tmpdir(), "suite-synthetic-"));
  vi.stubEnv("CAREER_DATA", root);
  vi.stubEnv("BANK_PATH", "");
  const dir = join(root, "bank");
  cpSync(fixture(3), dir, { recursive: true });
  return { root, dir };
}
afterEach(() => vi.unstubAllEnvs());

const deps: JobDeps = { ...defaultJobDeps, generate: async bank => {
  const claimIds = bank.facts!.filter(f => f.external.field === "title" || f.external.field === "body" &&
    ["contribution", "outcome"].includes(f.external.kind)).map(f => f.label);
  return checkCitations({ postingFound: true, summary: "Review", fewRequirements: true, context: [],
    requirements: [{ requirement: "Consulting", kind: "must", reasoning: "review", verdict: "partial", claimIds }] }, bank);
} };

test("first intake and selection are explicit, protection fails closed", () => {
  const { root, dir } = setup();
  const fresh = mkdtempSync(join(tmpdir(), "empty-v3-"));
  initDataFolder(fresh, "v3");
  expect(dataStatus({ env: { CAREER_DATA: fresh } }).state).toBe("no-bank");
  expect(() => loadGuardTerms({ dataRoot: fresh })).toThrow(/blocked/);
  expect(loadGuardTerms().terms).toEqual(expect.arrayContaining(["Alex Example", "Acme", "Example Parcel Co"]));
  const original = v3.fingerprint(dir);
  expect(() => requireV2()).toThrow(/I6/);
  expect(() => v2.writeBankFile(dir)).toThrow(/v2/);
  expect(() => v2.approveClaims(dir, { all: true })).toThrow(/v2/);
  expect(v3.fingerprint(dir)).toBe(original);
  expect(dataStatus().state).toBe("ok");
  const bad = join(dir, "person.md");
  writeFileSync(bad, readFileSync(bad, "utf8").replace("Alex", "Other"));
  expect(() => loadGuardTerms()).toThrow(/blocked/);
  expect(() => loadGapBank()).toThrow();
  renameSync(dir, join(root, "invalid"));
  cpSync(fixture(2), dir, { recursive: true });
  expect(loadGapBank().claims.length).toBeGreaterThan(0);
  writeFileSync(join(dir, "person.md"), "mixed");
  expect(() => loadGuardTerms()).toThrow(/blocked/);
});

test("browser follows provenance, prevents stale edits and protects incoming references", () => {
  const { dir } = setup();
  const data = browse(dir);
  if (!data.records) throw Error();
  const page = renderToStaticMarkup(<Records data={data} refresh={() => {}} />);
  expect(page).toContain("Sources");
  const role = data.records.find(r => r.kind === "role")!;
  expect(role.incoming.length).toBeGreaterThan(0);
  expect(role.fields.find(f => f.path === "title")?.sources).toContain("SOURCE-DISPATCH-INTERVIEW");
  const original = v3.fingerprint(dir);
  const base = { revision: data.revision, id: role.id };
  expect(() => maintainRecord(dir, { ...base, delete: true })).toThrow(/Broken references/);
  role.draft.frontmatter.title = "Consultant";
  const request = { ...base, record: role.draft };
  const preview = maintainRecord(dir, request);
  if (Array.isArray(preview)) throw Error();
  const apply = { ...request, token: preview.token };
  expect(() => maintainRecord(dir, apply)).toThrow(/confirmed/);
  expect(v3.fingerprint(dir)).toBe(original);
  maintainRecord(dir, { ...apply, confirmed: true });
  role.draft.frontmatter.title = "Stale";
  expect(() => maintainRecord(dir, request)).toThrow(/Stale/);
  expect(v3.readBankV3(dir).knowledge.cite({ id: role.id, path: "title" }).value).toBe("Consultant");
});

test("the model reads every fact, without Sources, record IDs or the person's name", () => {
  setup();
  const text = renderBank(loadGapBank());
  for (const fact of ["2025-12", "workshops", "did not operate", "18 to 3", "Example Parcel Co", "Routing systems"]) expect(text).toContain(fact);
  expect(text).not.toMatch(/ROLE-|SOURCE-|Alex Example/);
});

test("a disposable v3 Fit cites fields and Claims, detects changes and leaves v2 intact", async () => {
  const { dir, root } = setup();
  const { job } = saveJob({ posting, title: "Test", saved: "2026-01-01" });
  mkdirSync(join(root, "fits"));
  const old = join(root, "fits", "FIT-TEST.md");
  writeFileSync(old, "old");
  const result = await checkSavedJob({ job: job.id }, deps);
  const fit = readFit(job.id)!;
  expect(fit.lines[0]?.citations).toEqual(expect.arrayContaining([{ id: "ROLE-ACME-2024", path: "title" }, { id: "CONTRIBUTION-RETRY-REVIEW" }]));
  expect(readGaps(deps.gapsDir())[0]?.citations).toEqual(fit.lines[0]?.citations);
  expect(showJob(job.id).fit?.stale).toBe(false);
  expect((await loadJobView(job.id, defaultCvDeps))?.fit?.rows[0]?.claims.some(c => c.text === "Software Consultant")).toBe(true);
  setRequirements(job.id, [{ id: "R1", requirement: "Operations" }]);
  expect(showJob(job.id).fit?.stale).toBe(true);
  setRequirements(job.id, result.job.requirements);
  const role = v3.unstamped(v3.readBankV3(dir).knowledge.get("ROLE-ACME-2024"));
  role.frontmatter.title = "Consultant";
  const input = { update: [role] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  expect(showJob(job.id).fit?.stale).toBe(true);
  renameSync(dir, join(root, "offline"));
  cpSync(fixture(2), dir, { recursive: true });
  expect(deps.fitsDir()).toBe(join(root, "fits"));
  expect(readFileSync(old, "utf8")).toBe("old");
});

test("interview answers keep attribution and rationale in new packs without touching old files", () => {
  const { dir, root } = setup();
  const applications = join(root, "applications");
  const folder = join(applications, "acme/interview-packs/lead-example");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "v1.md"), "old");
  const row = { id: "acme::lead-example", company_slug: "acme", company: "Acme", role: "Lead Example", status: "interview" };
  mkdirSync(join(applications, "acme/job"));
  writeFileSync(join(applications, "acme/job/Lead Example at Acme.md"), "Lead Example\n\n## Requirements\n\n- Fix duplicate dispatches\n");
  const tracker = JSON.stringify({ version: 2, rows: [row] });
  writeFileSync(join(applications, "tracker.json"), tracker);
  const result = packForRowId({ applications, bank: dir }, row.id, "init", { newVersion: true });
  const pack = readFileSync(join(root, result.pack_path), "utf8");
  expect(pack).toContain("customer decided");
  expect(pack).toContain("delayed response");
  expect(pack).toContain("advised");
  expect(pack).toContain("18 to 3");
  expect(pack).not.toMatch(/Restricted|permission/i);
  expect(pack.split("## Interview-ready answers")[1]).not.toMatch(/SOURCE-|DECISION-/);
  expect(readFileSync(join(folder, "v1.md"), "utf8")).toBe("old");
  expect(readFileSync(join(applications, "tracker.json"), "utf8")).toBe(tracker);
});

test("keeping several declared roles distinct from ambiguous inherited roles", () => {
  const { dir } = setup();
  const bank = v3.readBankV3(dir);
  const role = v3.unstamped(bank.knowledge.get("ROLE-ACME-2024"));
  role.frontmatter.id = "ROLE-OTHER";
  role.frontmatter.employer = "Other";
  const project = v3.unstamped(bank.knowledge.get("PROJECT-RETRY-AUDIT"));
  delete project.frontmatter.engagements;
  project.frontmatter.roles = ["ROLE-ACME-2024", "ROLE-OTHER"];
  const input = { create: [role], update: [project] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  const facts = loadGapBank().facts!;
  const roles = (kind: string) => facts.find(f => f.external.kind === kind)?.external.routes.find(r => r.name === "role");
  expect(roles("project")?.status).toBe("multiple");
  expect(roles("contribution")?.status).toBe("ambiguous");
  expect(roles("contribution")?.paths).toHaveLength(2);
});

test("a named project in reasoning gets its own citation, and unsupported comparisons are removed from gaps", () => {
  setup();
  const bank = loadGapBank();
  const contribution = bank.facts!.find(f => f.external.kind === "contribution" && f.external.field === "body")!;
  const project = bank.facts!.find(f => f.external.kind === "project" && f.external.field === "name")!;
  const line = { requirement: "Review", kind: "must" as const, reasoning: "In the Retry audit, you reviewed duplicates.", claimIds: [contribution.label] };
  const result = checkCitations({ postingFound: true, summary: "", fewRequirements: true, context: [],
    requirements: [{ ...line, verdict: "strong" }, { ...line, verdict: "gap" }] }, bank);
  expect(result.report.requirements[0]?.claimIds).toContain(project.label);
  expect(result.report.requirements[1]?.reasoning).not.toContain("audit");
});

test("evidence labels are removed from the reasoning and the summary", () => {
  setup();
  const bank = loadGapBank();
  const label = bank.facts!.find(f => f.external.kind === "contribution" && f.external.field === "body")!.label;
  const { report } = checkCitations({ postingFound: true, summary: "You advised on retries [E2].", fewRequirements: true, context: [], requirements: [{
    requirement: "Review", kind: "must", verdict: "partial", claimIds: [label],
    reasoning: "You reviewed duplicates (E1), advised (E2, E3; E4) and owned the review (E5–E7). Missing: on-call work (E8 and E9). You used EC2 (AWS).",
  }] }, bank);
  expect(report.summary).toBe("You advised on retries.");
  expect(report.requirements[0]).toMatchObject({ claimIds: [label],
    reasoning: "You reviewed duplicates, advised and owned the review. Missing: on-call work. You used EC2 (AWS)." });
});

test("a gap quotes the facts it cites, never the model's own text", () => {
  setup();
  const bank = loadGapBank();
  const label = (id: string, field: string) => bank.facts!.find(f => f.citation.id === id && f.external.field === field)!.label;
  const reasons = (...lines: { verdict: "gap" | "strong"; claimIds: string[] }[]) => checkCitations({ postingFound: true, summary: "", fewRequirements: true, context: [],
    requirements: lines.map(line => ({ ...line, requirement: "Operations", kind: "must" as const, reasoning: "You cannot run services." })) }, bank)
    .report.requirements.map(r => r.reasoning);
  const plain = "The available evidence does not establish this requirement.";
  expect(reasons(
    { verdict: "gap", claimIds: [label("SKILL-DISTRIBUTED-SYSTEMS", "limitations"), label("ROLE-ACME-2024", "title")] },
    { verdict: "gap", claimIds: [label("DECISION-REQUEST-KEY", "body")] },
    { verdict: "gap", claimIds: [] },
    { verdict: "strong", claimIds: ["E999"] },
  )).toEqual([
    plain + ' The bank says: "title: Software Consultant" "I did not operate the customer\'s production service."',
    plain + ' The bank says: "The customer decided to reuse the same request key on every retry. Rationale: A delayed response could hide a successful dispatch. The key let the service recognise a repeated request."',
    plain,
    plain,
  ]);
});

test("a gap quotes only the sentences of a perspective that touch the requirement", () => {
  setup();
  const bank = loadGapBank();
  const fact = bank.facts!.find(f => f.external.kind === "perspective" && f.external.field === "body")!;
  fact.external.value = "I like design reviews. I want time with customers. I have not decided about Lisbon or a start date. I read a lot.";
  const reason = (requirement: string) => checkCitations({ postingFound: true, summary: "", fewRequirements: true, context: [],
    requirements: [{ requirement, kind: "must", verdict: "gap", reasoning: "", claimIds: [fact.label] }] }, bank).report.requirements[0]?.reasoning;
  expect(reason("Based in Lisbon")).toContain('The bank says: "… I have not decided about Lisbon or a start date. …"');
  expect(reason("Works with Kubernetes")).toContain(`"${fact.external.value}"`);
});

test("a Fit saved with permission choices still opens and asks for a new check", async () => {
  setup();
  const { job } = saveJob({ posting, title: "Test", saved: "2026-01-01" });
  await checkSavedJob({ job: job.id }, deps);
  const fit = readFit(job.id, deps.fitsDir())!;
  const old = { ...fit.input!, evidence: "digest of the old format", restricted: [{ id: "OUTCOME-DUPLICATE-DISPATCHES" }] };
  writeFit({ ...fit, input: old }, deps.fitsDir());
  expect(showJob(job.id).fit).toMatchObject({ stale: true, summary: "Review" });
  await checkSavedJob({ job: job.id }, deps);
  expect(showJob(job.id).fit?.stale).toBe(false);
  expect(readFit(job.id, deps.fitsDir())!.input).not.toHaveProperty("restricted");
});

test("changing generation during a check publishes no results", async () => {
  const { dir, root } = setup();
  const { job } = saveJob({ posting, title: "Test", saved: "2026-01-01" });
  const before = v3.fingerprint(root);
  await expect(checkSavedJob({ job: job.id }, { ...deps, generate: async (...args) => {
    const output = await deps.generate(...args);
    renameSync(dir, join(root, "offline"));
    cpSync(fixture(2), dir, { recursive: true });
    return output;
  } })).rejects.toThrow(/changed/);
  renameSync(dir, join(mkdtempSync(join(tmpdir(), "previous-")), "bank"));
  renameSync(join(root, "offline"), dir);
  expect(v3.fingerprint(root)).toBe(before);
});

test("private contacts and profiles stay out of reports but protected by the guard", () => {
  const { dir } = setup();
  const person = v3.unstamped(v3.readBankV3(dir).knowledge.get("PERSON"));
  person.frontmatter.contacts = { work: { channel: "email", value: "alex@example.test" } };
  person.frontmatter.profiles = { work: { name: "Profile", url: "https://example.test/uniqueperson" } };
  const input = { update: [person] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  expect(loadGuardTerms().terms).toEqual(expect.arrayContaining(["alex@example.test", "example.test/uniqueperson"]));
  expect(renderBank(loadGapBank())).not.toContain("example.test");
});

test("switching roots cannot apply a stale preview, even to an identical copy", () => {
  const first = setup();
  const data = browse(first.dir);
  if (!data.records) throw Error();
  const perspective = data.records.find(r => r.kind === "perspective")!;
  const request = { id: perspective.id, revision: data.revision, delete: true };
  const second = setup();
  const original = v3.fingerprint(second.dir);
  expect(() => maintainRecord(second.dir, request)).toThrow(/Stale/);
  expect(v3.fingerprint(second.dir)).toBe(original);
  const preview = maintainRecord(first.dir, request);
  if (Array.isArray(preview)) throw Error();
  maintainRecord(first.dir, { ...request, token: preview.token, confirmed: true });
  expect(v3.readBankV3(first.dir).retired.has(perspective.id)).toBe(true);
  expect(loadGapBank().facts?.some(f => f.citation.id === perspective.id)).toBe(true);
  vi.stubEnv("CAREER_DATA", first.root);
  expect(loadGapBank().facts?.some(f => f.citation.id === perspective.id)).toBe(false);
});

test("a fact that repeats the person's name or a record ID stays local", () => {
  const { dir } = setup();
  const item = v3.unstamped(v3.readBankV3(dir).knowledge.get("CONTRIBUTION-RETRY-REVIEW"));
  const body = item.body;
  for (const extra of ["Alex Example wrote it.", "See ROLE-ACME-2024."]) {
    item.body = body + " " + extra;
    const input = { update: [item] };
    v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
    expect(renderBank(loadGapBank())).not.toContain(extra);
    expect(loadGapBank().facts!.some(f => f.citation.id === item.frontmatter.id && f.external.field === "body")).toBe(false);
  }
});

test("wrong and broken manifests cannot fall back to another generation", () => {
  const { dir } = setup();
  for (const format of ["evidence-bank/99", "evidence-bank/2", ""]) {
    writeFileSync(join(dir, "bank.md"), "---\nformat: " + format + "\n---\n");
    expect(() => loadGapBank()).toThrow();
    expect(() => loadGuardTerms()).toThrow(/blocked/);
    expect(dataStatus().state).toBe("bad-bank");
  }
});
