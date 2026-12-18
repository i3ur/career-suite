import { cpSync, mkdtempSync, readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { v2, dataStatus, initDataFolder, loadGuardTerms, readFit, readGaps, requireV2, saveJob, v3 } from "@career/core";
import { browse, maintainRecord } from "../../../apps/evidence-bank/src/records.ts";
import { Records } from "../../../apps/evidence-bank/src/client/Records.tsx";
import { defaultCvDeps, loadJobView } from "../../../apps/cv/src/api.ts";
import { packForRowId } from "../../../apps/applications/src/prep.ts";
import { checkCitations, checkGaps, checkSavedJob, defaultJobDeps, loadGapBank, renderBank, reviewGap, setRequirements, showJob, type JobDeps } from "../src/index.ts";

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
  expect(renderToStaticMarkup(<Records data={data} refresh={() => {}} />)).toContain("Sources");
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

test("external labels preserve role dates, usage and limits, restricted permission is single use", async () => {
  setup();
  const text = renderBank(loadGapBank());
  expect(text).toContain("2025-12");
  expect(text).toContain("workshops");
  expect(text).toContain("did not operate");
  expect(text).not.toMatch(/Example Parcel Co|18 to 3|ROLE-|SOURCE-|Alex Example/);
  const review = await reviewGap({ posting }, deps);
  const selection = { token: review.token, indices: review.choices.map((_, i) => i) };
  expect(review.choices.some(c => c.suggested)).toBe(true);
  expect(JSON.stringify(await checkGaps({ posting, selection }, deps))).toContain("18 to 3");
  await expect(checkGaps({ posting, selection }, deps)).rejects.toThrow(/expired/);
  expect(renderBank(loadGapBank())).not.toContain("18 to 3");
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
  role.frontmatter.disclosure = "private";
  const input = { update: [role] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  expect(showJob(job.id).fit?.stale).toBe(true);
  renameSync(dir, join(root, "offline"));
  cpSync(fixture(2), dir, { recursive: true });
  expect(deps.fitsDir()).toBe(join(root, "fits"));
  expect(readFileSync(old, "utf8")).toBe("old");
});

test("public answers keep attribution and rationale in new packs without touching old files", () => {
  const { dir, root } = setup();
  const applications = join(root, "applications");
  const folder = join(applications, "acme/interview-packs/lead-example");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "v1.md"), "old");
  const row = { id: "acme::lead-example", company_slug: "acme", company: "Acme", role: "Lead Example", status: "interview" };
  const tracker = JSON.stringify({ version: 2, rows: [row] });
  writeFileSync(join(applications, "tracker.json"), tracker);
  const result = packForRowId({ applications, bank: dir }, row.id, "init", { newVersion: true });
  const pack = readFileSync(join(root, result.pack_path), "utf8");
  expect(pack).toContain("customer decided");
  expect(pack).toContain("delayed response");
  expect(pack).toContain("advised");
  expect(pack).not.toMatch(/18 to 3|Example Parcel Co/);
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

test("restricted checks never persist the figure or allow replay, disclosure drift invalidates the fit", async () => {
  const { dir } = setup();
  const { job } = saveJob({ posting, title: "Test", saved: "2026-01-01" });
  const review = await reviewGap({ posting }, deps);
  const selection = { token: review.token, indices: review.choices.map((_, i) => i) };
  const result = await checkSavedJob({ job: job.id, selection }, { ...deps, generate: async (...args) => {
    const checked = await deps.generate(...args);
    checked.report.summary = checked.report.requirements[0]!.reasoning = "18 to 3";
    return checked;
  } });
  expect(result.fit.input?.restricted.length).toBeGreaterThan(0);
  expect(showJob(job.id).fit?.stale).toBe(false);
  expect(JSON.stringify([readFit(job.id, deps.fitsDir()), readGaps(deps.gapsDir())])).not.toContain("18 to 3");
  const pending = await reviewGap({ posting }, deps);
  const outcome = v3.unstamped(v3.readBankV3(dir).knowledge.get("OUTCOME-DUPLICATE-DISPATCHES"));
  outcome.frontmatter.disclosure = { default: "restricted", instructions: "Ask for an anonymous interview." };
  const input = { update: [outcome] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  expect(showJob(job.id).fit?.stale).toBe(true);
  await expect(checkGaps({ posting, selection: { ...selection, token: pending.token } }, deps)).rejects.toThrow(/expired/);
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

test("protected names repeated in otherwise public prose stay local", () => {
  const { dir } = setup();
  const item = v3.unstamped(v3.readBankV3(dir).knowledge.get("CONTRIBUTION-RETRY-REVIEW"));
  item.body += " The customer was Example Parcel Co.";
  const input = { update: [item] };
  v3.applyProposal(dir, input, v3.previewProposal(dir, input).token, true);
  expect(renderBank(loadGapBank())).not.toContain("Example Parcel Co");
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
