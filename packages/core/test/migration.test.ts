import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { migrate } from "../src/migration/cli.ts";
import { load, paths, update } from "../src/migration/workspace.ts";
import { scan } from "../src/migration/inventory.ts";
import { preview, suggestions, type Operation } from "../src/migration/plan.ts";
import { fingerprint } from "../src/bank-v3/transaction.ts";
import { readVersionedBank } from "../src/versioned-bank.ts";
import { readBankV3 } from "../src/bank-v3/bank.ts";
import { checkBank } from "../src/bank-v2/check.ts";

let temp: string, workspace: string, plan: string, source: string;
const p = () => paths(workspace);
const state = () => load(p());
const run = (command: string, options: Parameters<typeof migrate>[1] = {}, ...ids: string[]) =>
  migrate([command, ...ids], { workspace, ...options });
const yes = (token: string) => ({ preview: token, "confirmed-by-user": true });
const view = () => preview(scan(source), JSON.parse(readFileSync(plan, "utf8")), state().decisions);
const save = (ops: Operation[]) => writeFileSync(plan, JSON.stringify(ops));
const confirm = (...ids: string[]) => run("confirm", { plan, ...yes(view().token), "allow-disclosure-change": true }, ...ids);
const complete = () => confirm(...view().review.map(r => r.id));
const activate = () => {
  complete();
  run("stage");
  run("verify");
  run("activate", yes(state().report!.token));
};
const attachment = "sources/2026-01-15-cv.md";
const title = "CLM-ACME-TITLE-01";
const api = "CLM-ACME-API-01";
const role = "ROLE-ACME-2020";
const account = "SOURCE-ACME-INTERVIEW";

function pilot() {
  const report = scan(source);
  const ops = suggestions(report).plan;
  const document = ops.find(op => op.action === "record" && op.origin === "attachment")!;
  if (document.action !== "record") throw new Error();
  const keys = (...ids: string[]) => report.inputs.filter(i => ids.includes(i.owner) && !ops.some(op => op.inputs.includes(i.key))).map(i => i.key);
  const roleKeys = keys(role, title);
  const work = keys(api);
  const skill = keys("CLM-SKILL-GO-01");
  const sources = [account];
  const disclosure = { default: "restricted", instructions: "CV use only." };
  ops.push(
    { action: "record", inputs: [], reason: "Synthetic clarification", origin: "new-account",
      record: { frontmatter: { id: account, kind: "source", type: "conversation", title: "API interview", disclosure: "private" },
        body: "I built about 12 internal APIs at Acme. I wrote Go services there for three years." } },
    { action: "record", inputs: [attachment + "#file"], reason: "Name on document",
      record: { frontmatter: { id: "PERSON", kind: "person", name: "Alex Example", sources: [document.record.frontmatter.id], disclosure: "private" }, body: "" } },
    { action: "record", inputs: roleKeys, reason: "Reconcile title", fields: { [title + "#statement"]: "title" },
      record: { frontmatter: { id: role, kind: "role", employer: "Acme", title: "Software Engineer",
        when: { from: "2020-03", to: "present" }, sources: ["SOURCE-2026-01-02-ACME-TITLE", document.record.frontmatter.id], disclosure }, body: "" } },
    { action: "record", inputs: skill, reason: "Practical use only",
      record: { frontmatter: { id: "SKILL-GO", kind: "skill", name: "Go", sources, disclosure }, body: "" } },
    { action: "record", inputs: skill, reason: "Separate use from capability",
      record: { frontmatter: { id: "CONTRIBUTION-GO", kind: "contribution", role, skills: ["SKILL-GO"], sources, disclosure,
        attribution: { actor: "self", involvement: ["implemented"] } }, body: "I wrote Go services for three years." } },
    { action: "record", inputs: work, reason: "Missing imported interview replaced by independent account",
      record: { frontmatter: { id: "CONTRIBUTION-API", kind: "contribution", role, sources, disclosure,
        attribution: { actor: "self", involvement: ["implemented"] } }, body: "I built about 12 internal APIs." } },
    { action: "exclude", inputs: keys("CLM-APP-GLOBEX-MOTIVATION-01"), reason: "Obsolete application preference" },
  );
  for (const owner of new Set(report.inputs.map(i => i.owner))) {
    const inputs = keys(owner);
    if (inputs.length) ops.push({ action: "queue", inputs, reason: "Resolve separately",
      detail: "Check the original account: " + report.inputs.filter(i => inputs.includes(i.key) && !i.reference).map(i => i.value).join(" / ") });
  }
  return ops;
}

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), "migration-"));
  workspace = join(temp, "rehearsal");
  plan = join(temp, "plan.json");
  run("init");
  source = p().source;
  save(pilot());
});
afterEach(() => { vi.useRealTimers(); rmSync(temp, { recursive: true, force: true }); });

it("rehearses split, merge, explicit exclusion, independent attachments, activation and repeated rollback", async () => {
  const before = fingerprint(source);
  const first = view();
  expect(first.unresolved).toEqual([]);
  expect(first.mappings["CLM-SKILL-GO-01#statement"]?.sort()).toEqual(["CONTRIBUTION-GO", "SKILL-GO"]);
  expect(first.mappings[title + "#statement"]).toEqual([role]);
  expect(scan(source).imported).toEqual([api + "#evidence.0"]);
  save(pilot().reverse());
  expect(view().token).toBe(first.token);
  activate();
  const active = state();
  expect(active.selection).toBe("candidate");
  const { bank, queue } = active.candidate!;
  const checked = readBankV3(bank);
  expect(checked.knowledge.skillUsage("SKILL-GO")).toHaveLength(1);
  expect(checked.knowledge.cite({ id: role, path: "title" }).value).toBe("Software Engineer");
  const doc = checked.entities.find(e => e.frontmatter.kind === "source" && e.frontmatter.locator)!.frontmatter;
  if (doc.kind !== "source") throw new Error();
  expect(readFileSync(join(bank, doc.locator!))).toEqual(readFileSync(join(source, attachment)));
  const citations = [{ id: "CONTRIBUTION-API", path: "body" }];
  for (const audience of ["public", "interview", "application", "internal"]) {
    expect(checked.knowledge.checkDisclosure(citations[0]!, { audience, purpose: "test" }).status).toBe("requires-permission");
  }
  expect(readFileSync(queue, "utf8")).toContain("Any cloud certifications?");
  writeFileSync(join(bank, "new-work.txt"), "Keep my work");
  const request = run("restore");
  if (typeof request !== "object" || !("token" in request)) throw new Error();
  run("restore", yes(request.token!));
  run("restore");
  expect(state().selection).toBe("original");
  expect(state().preserved?.changed).toBe(true);
  expect(readFileSync(join(bank, "new-work.txt"), "utf8")).toBe("Keep my work");
  expect(fingerprint(source)).toBe(before);
  expect(checkBank(source, { strict: true }).issues.filter(i => i.level === "error")).toEqual([]);
  renameSync(source, join(temp, "offline"));
  renameSync(p().work, join(temp, "offline-work"));
  const selected = readVersionedBank(bank);
  if (selected.format !== "evidence-bank/3") throw new Error();
  expect(selected.bank.entities.length).toBeGreaterThan(5);
  expect(selected.bank.knowledge.skillUsage("SKILL-GO")).toHaveLength(1);
  expect(readFileSync(join(bank, doc.locator!)).length).toBeGreaterThan(0);
  expect(readFileSync(queue, "utf8")).not.toContain("CLM-");
});

it("stages only complete groups, blocks partial verification and reproduces dates", () => {
  confirm("PERSON", "CONTRIBUTION-GO");
  expect(() => run("stage")).toThrow(/Person/);
  confirm(...view().review.filter(r => r.id.startsWith("SOURCE-DOCUMENT")).map(r => r.id));
  run("stage");
  const first = state().candidate!;
  expect(first.records).toBe(2);
  run("verify");
  expect(state().report?.passed).toBe(false);
  expect(() => run("activate")).toThrow(/verification/);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2031-02-01"));
  confirm("PERSON");
  run("stage");
  expect(state().candidate?.digest).toBe(first.digest);
});

it("binds exact decisions, requires disclosure review and invalidates dependent decisions only", () => {
  const token = view().token;
  expect(() => run("confirm", { plan, ...yes(token) }, role)).toThrow(/disclosure/);
  complete();
  const ops = pilot();
  const op = ops.find(o => o.action === "record" && o.record.frontmatter.id === account)!;
  if (op.action !== "record") throw new Error();
  op.record.body += " My estimate is approximate.";
  save(ops);
  expect(() => run("confirm", { plan, ...yes(token) }, account)).toThrow(/current/);
  expect(view().review.filter(r => r.status === "stale").map(r => r.id)).toEqual(["CONTRIBUTION-API", "CONTRIBUTION-GO", "SKILL-GO", account]);
  run("decline", { plan, ...yes(view().token) }, account);
  run("stage");
  expect(readBankV3(state().candidate!.bank).entities.some(e => e.frontmatter.id === account)).toBe(false);
});

it("stops on drift and refreshes the baseline only after acknowledgement", () => {
  complete();
  const original = state();
  appendFileSync(join(source, attachment), "Changed");
  expect(() => run("stage")).toThrow(/drift/);
  const diff = run("diff");
  if (typeof diff !== "object" || !("token" in diff)) throw new Error();
  expect(() => run("refresh", { preview: diff.token })).toThrow(/acknowledge/);
  run("refresh", { preview: diff.token, "acknowledge-history": true });
  expect(fingerprint(original.snapshot)).toBe(original.input.version);
  expect(view().review.find(r => r.id === "PERSON")?.status).toBe("stale");
  expect(view().review.find(r => r.id === account)?.status).toBe("confirm");
});

it("diagnoses missing originals without allowing migration from invalid v2", () => {
  rmSync(join(source, attachment));
  const before = fingerprint(workspace);
  expect(run("inventory")).toMatchObject({ errors: expect.arrayContaining([expect.stringContaining("does not exist")]) });
  expect(() => run("preview")).toThrow(/Strict/);
  expect(fingerprint(workspace)).toBe(before);
});

it("rejects unstamped imports posing as evidence, legacy references and broken targets", () => {
  const ops = pilot();
  const person = ops.find(o => o.action === "record" && o.record.frontmatter.id === "PERSON")!;
  if (person.action !== "record") throw new Error();
  person.record.frontmatter.approved = "fake";
  expect(() => preview(scan(source), ops)).toThrow(/approved/);
  delete person.record.frontmatter.approved;
  person.record.frontmatter.name = title;
  expect(() => preview(scan(source), ops)).toThrow(/Legacy/);
  person.record.frontmatter.name = "Alex";
  person.record.frontmatter.sources = ["SOURCE-MISSING"];
  expect(preview(scan(source), ops).waiting.find(w => w.id === "PERSON")?.missing).toContain("SOURCE-MISSING");
  ops.push({ action: "record", inputs: [api + "#statement"], origin: "note", reason: "Fake",
    record: { frontmatter: { kind: "source", id: "SOURCE-FAKE" }, body: "Made up" } });
  expect(() => preview(scan(source), ops)).toThrow(/Note/);
});

it("checks drift under lock and rejects a tampered candidate after verification", () => {
  complete();
  run("stage");
  run("verify");
  const before = state();
  appendFileSync(join(before.candidate!.bank, "person.md"), "changed");
  expect(() => run("activate", yes(before.report!.token))).toThrow(/Verification changed/);
  expect(state()).toEqual(before);
  expect(() => update(p(), before, before.input.version, "test", () => {
    appendFileSync(join(source, attachment), "changed");
  })).toThrow(/drift/);
  expect(state()).toEqual(before);
});

function cli(args: string[], inject = "") {
  const script = join(import.meta.dirname, "../src/cli.ts");
  const hooks = inject ? ["--import", "data:text/javascript," + encodeURIComponent(
    'import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";' + inject + ';syncBuiltinESMExports()'
  )] : [];
  return spawnSync(process.execPath, ["--import", "tsx", ...hooks, script, "migrate", ...args, "--workspace", workspace],
    { encoding: "utf8", env: { ...process.env, CAREER_DATA: join(temp, "unused") } });
}

it.each(["stage", "verify", "activate"])("recovers after the CLI dies during %s", command => {
  complete();
  if (command !== "stage") run("stage");
  if (command === "activate") run("verify");
  const before = state();
  const args = command === "activate" ? [command, "--confirmed-by-user", "--preview", before.report!.token] : [command];
  const interrupted = cli(args, command === "stage"
    ? 'const write = fs.writeFileSync; fs.writeFileSync = (file,...rest) => {write(file,...rest); if(String(file).endsWith("/bank.md")) process.exit(83)}'
    : 'fs.renameSync = () => process.exit(83)');
  expect(interrupted.status, interrupted.stderr).toBe(83);
  expect(state()).toEqual(before);
  expect(() => run("stage")).toThrow(/EEXIST/);
  run("recover");
  const retry = cli(args);
  expect(retry.status, retry.stderr).toBe(0);
  expect(state().event).toBe(command);
});

it("rehearses the public CLI from inventory to rollback and keeps unrelated files untouched", () => {
  const history = join(workspace, "original", "unrelated.txt");
  writeFileSync(history, "untouched");
  const execute = (...args: string[]) => {
    const result = cli(args);
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  expect(execute("inventory").errors).toEqual([]);
  const review = execute("preview", "--plan", plan);
  execute("confirm", "--plan", plan, "--preview", review.token, "--confirmed-by-user", "--allow-disclosure-change",
    ...review.review.map((r: { id: string }) => r.id));
  const candidate = execute("stage");
  const report = execute("verify");
  expect(report.passed).toBe(true);
  execute("activate", "--preview", report.token, "--confirmed-by-user");
  expect(execute("status").bank).toBe(candidate.bank);
  const restore = execute("restore");
  execute("restore", "--preview", restore.token, "--confirmed-by-user");
  expect(execute("status").bank).toBe(source);
  expect(readFileSync(history, "utf8")).toBe("untouched");
}, 30000);

it("rejects normal roots, symlinks, duplicate creation and implicit data resolution", () => {
  expect(() => migrate(["init"], {})).toThrow(/workspace/);
  expect(() => migrate(["activate"], { workspace: join(workspace, "original") })).toThrow();
  expect(() => run("init")).toThrow(/EEXIST/);
  symlinkSync(attachment, join(source, "alias"));
  expect(() => run("inventory")).toThrow(/link/);
  const cli = spawnSync(process.execPath, ["--import", "tsx", join(import.meta.dirname, "../src/cli.ts"), "migrate", "activate"],
    { encoding: "utf8", env: { ...process.env, CAREER_DATA: workspace } });
  expect(cli.status).toBe(1);
  expect(cli.stderr).toMatch(/workspace/);
});

it("stages the parcel interview across all kinds and preserves attribution and field restrictions", async () => {
  const { writeEntity } = await import("../src/bank-v2/write.ts");
  const parcel = readBankV3(join(import.meta.dirname, "fixtures/sample-bank-v3"));
  const note = "UCN-2026-01-15-dispatch";
  const body = parcel.knowledge.get("SOURCE-DISPATCH-INTERVIEW").body;
  writeEntity(source, { id: note, kind: "note", fields: { date: "2026-01-15", title: "Dispatch review interview", source: "conversation" }, body });
  const diff = run("diff");
  if (typeof diff !== "object" || !("token" in diff)) throw new Error();
  run("refresh", { preview: diff.token, "acknowledge-history": true });
  const ops = pilot().filter(op => op.action !== "record" || (!op.inputs.includes(note + "#body") && op.record.frontmatter.id !== "PERSON"));
  const inputs = scan(source).inputs.filter(i => i.owner === note).map(i => i.key);
  for (const entity of parcel.entities) {
    const frontmatter = Object.fromEntries(Object.entries(entity.frontmatter)
      .filter(([key]) => !key.startsWith("confirmed_") && key !== "confirmation_hash"));
    const { id, kind } = entity.frontmatter;
    ops.push({ action: "record", reason: "Split the original account by actor and question",
      inputs: kind === "source" ? inputs : [note + "#body"], ...(kind === "source" && { origin: "note" as const }),
      record: { frontmatter: { ...frontmatter, id, kind }, body: entity.body } });
  }
  save(ops);
  activate();
  const { knowledge } = readBankV3(state().candidate!.bank);
  const citations = [
    { id: "CONTRIBUTION-RETRY-REVIEW", path: "body" },
    { id: "OUTCOME-DUPLICATE-DISPATCHES", path: "body" },
    { id: "ENGAGEMENT-DISPATCH", path: "customer" },
  ];
  const cv = await knowledge.release(citations, { audience: "public", purpose: "CV" });
  expect(cv).toEqual([{ label: "[1]", value: parcel.knowledge.get(citations[0]!.id).body }]);
  const interview = await knowledge.release(citations, { audience: "interviewer", purpose: "anonymous interview" }, () => true);
  expect(interview).toHaveLength(2);
  expect(interview[1]?.value).toContain("never measured separately");
  expect(knowledge.cite(citations[1]!).attribution?.actor).toBe("customer");
  expect(knowledge.skillUsage("SKILL-DISTRIBUTED-SYSTEMS")).toHaveLength(2);
});

it("detects exact duplicates and explicit disposition conflicts without merging on its own", () => {
  const duplicate = "CLM-ACME-API-02";
  writeFileSync(join(source, "claims", duplicate + ".md"), readFileSync(join(source, "claims", api + ".md"), "utf8").replace(api, duplicate));
  const report = scan(source);
  expect(suggestions(report).merges).toContainEqual([api, duplicate]);
  const ops = pilot();
  ops.push({ action: "exclude", inputs: [api + "#statement"], reason: "Should conflict" });
  expect(() => preview(report, ops)).toThrow(/Conflicting/);
});

it("does not reactivate an old confirmation on disclosure edits or accept changed backups", () => {
  complete();
  const ops = pilot();
  const work = ops.find(op => op.action === "record" && op.record.frontmatter.id === "CONTRIBUTION-GO")!;
  if (work.action !== "record") throw new Error();
  work.record.frontmatter.disclosure = "public";
  save(ops);
  expect(view().review.find(r => r.id === "CONTRIBUTION-GO")?.status).toBe("stale");
  confirm("PERSON");
  save(pilot());
  expect(view().review.find(r => r.id === "CONTRIBUTION-GO")?.status).toBe("stale");
  complete();
  run("stage");
  const first = state().candidate!;
  run("stage");
  expect(state().candidate).toEqual(first);
  appendFileSync(join(state().snapshot, attachment), "unexpected");
  expect(run("verify")).toMatchObject({ passed: false, issues: ["Backup mismatch"] });
});

it("classifies new pending material and untracked files, and reopens only affected records after deletion", () => {
  complete();
  const old = state();
  const review = join(source, "review", "pending.txt");
  writeFileSync(review, "Ask about deployment work");
  writeFileSync(join(source, "unclassified.bin"), Buffer.from([0, 255, 7]));
  rmSync(join(source, "stories", "STORY-ACME-OUTAGE.md"));
  const diff = run("diff");
  if (typeof diff !== "object" || !("token" in diff)) throw new Error();
  run("refresh", { preview: diff.token, "acknowledge-history": true });
  const result = run("preview");
  expect(result).toMatchObject({ unresolved: expect.arrayContaining(["unclassified.bin#file", "review/pending.txt#file"]) });
  expect(state().decisions.PERSON).toEqual(old.decisions.PERSON);
  expect(fingerprint(old.snapshot)).toBe(old.input.version);
  run("stage");
  expect(run("verify")).toMatchObject({ passed: false });
});

it("refuses a live migration lock and a queue replaced with a symbolic link", () => {
  complete();
  run("stage");
  const candidate = state().candidate!;
  writeFileSync(p().lock, JSON.stringify({ pid: process.pid, id: candidate.generation }));
  expect(() => run("recover")).toThrow(/still running/);
  rmSync(p().lock);
  const target = join(temp, "copy.json");
  renameSync(candidate.queue, target);
  symlinkSync(target, candidate.queue);
  expect(run("verify")).toMatchObject({ passed: false });
});

it("keeps the original and the published selection intact if input changes mid-stage", () => {
  complete();
  const before = state();
  const result = cli(["stage"], `
    const write = fs.writeFileSync;
    fs.writeFileSync = (file, ...rest) => {
      write(file, ...rest);
      if (String(file).endsWith("/bank.md")) fs.appendFileSync(${JSON.stringify(join(source, attachment))}, "independent edit");
    }`);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/drift/);
  expect(state()).toEqual(before);
  expect(readFileSync(join(source, attachment), "utf8")).toMatch(/independent edit$/);
});

it("round-trips an explicit v2 copy without publishing a bank or recording decisions", () => {
  const workspace = join(temp, "unsigned");
  const before = fingerprint(source);
  const inventory = join(temp, "unsigned-inventory");
  expect(migrate(["rehearse"], { from: source, workspace: inventory })).toMatchObject({ version: before });
  expect(JSON.parse(readFileSync(join(inventory, "plan.json"), "utf8")).version).toBe(before);
  const ops = pilot();
  const original = ops.find(op => op.action === "record" && op.origin === "new-account")!;
  if (original.action !== "record") throw new Error();
  original.origin = "original";
  original.inputs = [api + "#statement"];
  original.record.frontmatter.type = "document";
  original.record.body = "";
  const rehearse = () => migrate(["rehearse"], { from: source, workspace, plan });
  writeFileSync(plan, JSON.stringify({ version: "stale", plan: ops }));
  expect(rehearse).toThrow(/inventory/);
  writeFileSync(plan, JSON.stringify({ version: before, plan: ops }));
  expect(rehearse()).toMatchObject({ unsigned: true, completeCoverage: true, attachments: 2 });
  const result = JSON.parse(readFileSync(join(workspace, "proposal.json"), "utf8"));
  const file = result.create.find((r: { frontmatter: { id: string } }) => r.frontmatter.id === account).frontmatter.locator;
  expect(readFileSync(join(workspace, file))).toEqual(readFileSync(join(source, "claims", api + ".md")));
  expect(JSON.stringify(result)).not.toMatch(/confirmed_at|confirmation_hash/);
  expect(fingerprint(source)).toBe(before);
  expect(fingerprint(paths(workspace).source)).toBe(before);
  expect(() => migrate(["activate"], { workspace })).toThrow();
  expect(rehearse).toThrow(/EEXIST/);
});

it("rehearses only named private conversations without stamping or counting them as v2 inputs", () => {
  const ops = pilot();
  const version = fingerprint(source);
  const trial = (name: string, privateConversations: string[]) => {
    writeFileSync(plan, JSON.stringify({ version, plan: ops, privateConversations }));
    return migrate(["rehearse"], { from: source, workspace: join(temp, name), plan });
  };
  const op = ops.find(o => o.action === "record" && o.origin === "new-account")!;
  if (op.action !== "record") throw new Error();
  const id = op.record.frontmatter.id;
  expect(trial("private", [id])).toMatchObject({
    unsigned: true, privateConversations: [id], inputs: scan(source).inputs.length, completeCoverage: true,
  });
  const proposal = readFileSync(join(temp, "private", "proposal.json"), "utf8");
  expect(JSON.parse(proposal).create).toContainEqual(op.record);
  expect(proposal).not.toMatch(/confirmed_at|confirmation_hash/);
  expect(() => trial("missing", [id, "SOURCE-UNKNOWN"])).toThrow(/missing/);
  expect(() => trial("duplicate", [id, id])).toThrow(/Duplicate/);
  op.record.frontmatter.type = "personal_account";
  expect(() => trial("wrong-kind", [id])).toThrow(/private conversation/);
  op.record.frontmatter.type = "conversation";
  op.record.frontmatter.disclosure = "public";
  expect(() => trial("public", [id])).toThrow(/private conversation/);
  expect(fingerprint(source)).toBe(version);
});

it("rejects confirmations, unlisted accounts and public copies of original records in a rehearsal", () => {
  const options = { from: source, workspace: join(temp, "rejected"), plan };
  const ops = pilot();
  const version = fingerprint(source);
  writeFileSync(plan, JSON.stringify({ version, plan: ops }));
  expect(() => migrate(["rehearse"], { ...options, "confirmed-by-user": true })).toThrow(/without confirmation/);
  expect(() => migrate(["rehearse"], options)).toThrow(/original evidence/);
  const accountOp = ops.find(op => op.action === "record" && op.origin === "new-account")!;
  if (accountOp.action !== "record") throw new Error();
  accountOp.origin = "original";
  accountOp.inputs = [api + "#statement"];
  accountOp.record.frontmatter.type = "document";
  accountOp.record.frontmatter.disclosure = "public";
  accountOp.record.body = "";
  expect(() => preview(scan(source), ops)).toThrow(/private original/);
  expect(fingerprint(source)).toBe(version);
});

it("maps both v2 Notes to one private consolidated Source and checks the correction link", () => {
  const report = scan(source);
  const correction = report.inputs.find(i => i.field === "supersedes")!;
  const notes = report.inputs.filter(i => i.owner === correction.owner || i.owner === correction.reference);
  const inputs = notes.map(i => i.key);
  const frontmatter = { id: "SOURCE-RECONCILED", kind: "source", type: "document",
    title: "Consolidated account", disclosure: "private" };
  const op = { action: "record", origin: "consolidated", inputs, reason: "Reconcile accounts",
    record: { frontmatter, body: "The title was confirmed. The count was about 12 APIs." } };
  const result = preview(report, [op]);
  for (const key of inputs) expect(result.mappings[key]).toEqual([frontmatter.id]);
  expect(() => preview(report, [{ ...op, inputs: inputs.filter(k => k !== correction.key) }])).toThrow(/linked Note/);
  expect(() => preview(report, [{ ...op, inputs: inputs.filter(k => k !== correction.owner + "#body") }])).toThrow(/linked Note/);
  frontmatter.disclosure = "public";
  expect(() => preview(report, [op])).toThrow(/private consolidation/);
});
