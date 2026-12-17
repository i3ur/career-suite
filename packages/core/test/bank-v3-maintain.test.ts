import { spawn, spawnSync } from "node:child_process";
import { chmodSync, statSync, symlinkSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { v3, readVersionedBank } from "../src/index.ts";
import { applyProposal } from "../src/bank-v3/proposal.ts";
import { fingerprint, recover } from "../src/bank-v3/transaction.ts";

const sample = join(import.meta.dirname, "fixtures/sample-bank-v3");
const cli = join(import.meta.dirname, "../src/cli.ts");
let root: string, dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "maintain-"));
  dir = join(root, "bank");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const source = { frontmatter: { id: "SOURCE-TEST", kind: "source", type: "conversation", title: "Test", disclosure: "private" },
  body: "I reviewed the test plan." };
const contribution = { frontmatter: { id: "CONTRIBUTION-TEST", kind: "contribution", disclosure: "public",
  attribution: { actor: "self", involvement: ["reviewed"] }, sources: ["SOURCE-TEST"] }, body: source.body };
const person = { frontmatter: { id: "PERSON", kind: "person", name: "Test Person", disclosure: "private", sources: ["SOURCE-TEST"] }, body: "" };
const batch = { create: [contribution, source] };
const preview = (input: unknown) => v3.previewProposal(dir, input);
const apply = (input: unknown) => applyProposal(dir, input, preview(input).token, true);
const copy = () => cpSync(sample, dir, { recursive: true });
function run(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", cli, ...args, "--bank", dir], { encoding: "utf8" });
}

describe("private preview and confirmed batch", () => {
  it.each([true, false])("creates Person and Source together (empty directory: %s)", empty => {
    if (empty) mkdirSync(dir);
    expect(() => preview(batch)).toThrow(/PERSON/);
    const input = { create: [person, source] };
    const before = fingerprint(dir);
    const review = preview(input);
    expect(() => applyProposal(dir, input, review.token, false)).toThrow(/confirmed-by-user/);
    expect(fingerprint(dir)).toBe(before);
    expect(readdirSync(root)).toEqual(empty ? ["bank"] : []);
    apply(input);
    expect(v3.readBankV3(dir).entities).toHaveLength(2);
    expect(() => apply(input)).toThrow(/already exists/);
  });

  it("keeps a preview across UTC midnight and stamps the day of apply", () => {
    copy();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-30T23:59:59Z"));
      const { token } = preview(batch);
      vi.setSystemTime(new Date("2026-01-31T00:00:01Z"));
      applyProposal(dir, batch, token, true);
      expect(v3.readBankV3(dir).knowledge.get("SOURCE-TEST").frontmatter.confirmed_at).toBe("2026-01-31");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects a stale replacement and exposes no direct writer for replaying the old stamp", () => {
    apply({ create: [person, source] });
    const correction = { update: [{ ...person, frontmatter: { ...person.frontmatter, name: "Corrected" } }] };
    const replacement = { update: [{ ...person, frontmatter: { ...person.frontmatter, name: "Other" } }] };
    const { token } = preview(replacement);
    apply(correction);
    expect(() => applyProposal(dir, replacement, token, true)).toThrow(/Stale/);
    expect(v3).not.toHaveProperty("writeEntity");
    expect(v3.readBankV3(dir).knowledge.cite({ id: "PERSON", path: "name" }).value).toBe("Corrected");
  });

  it.each(["absent", "empty", "alias"])("keeps a new bank out of an existing bank (%s)", kind => {
    copy();
    const parent = join(dir, "roles");
    const alias = join(root, "alias");
    if (kind === "alias") symlinkSync(parent, alias);
    const nested = join(kind === "alias" ? alias : parent, "new");
    if (kind === "empty") mkdirSync(nested);
    const before = fingerprint(dir);
    const input = { create: [person, source] };
    expect(() => v3.previewProposal(nested, input)).toThrow(/nested bank/);
    expect(() => applyProposal(nested, input, "token", true)).toThrow(/nested bank/);
    expect(fingerprint(dir)).toBe(before);
    expect(v3.readBankV3(dir).entities).toHaveLength(14);
  });

  it("rejects a directory at a new private Source path, including after preview", () => {
    copy();
    const { token } = preview(batch);
    const destination = join(dir, "sources", "SOURCE-TEST.md");
    mkdirSync(destination);
    chmodSync(destination, 0o755);
    const before = fingerprint(dir);
    expect(() => preview(batch)).toThrow(/destination already exists.*SOURCE-TEST/);
    expect(() => applyProposal(dir, batch, token, true)).toThrow(/destination already exists/);
    expect(fingerprint(dir)).toBe(before);
    expect(statSync(destination).isDirectory()).toBe(true);
    expect(readdirSync(root)).toEqual(["bank"]);
  });

  it("binds the proposal and every bank file, including unrelated changes", () => {
    copy();
    const before = fingerprint(dir);
    const { token, review } = preview(batch);
    expect(review[0]?.after).toEqual(contribution);
    expect(preview(batch).token).toBe(token);
    const changed = { create: [source, { ...contribution, body: "Different" }] };
    expect(() => applyProposal(dir, changed, token, true)).toThrow(/Stale/);
    expect(fingerprint(dir)).toBe(before);
    writeFileSync(join(dir, "attachment"), "keep me");
    expect(() => applyProposal(dir, batch, token, true)).toThrow(/Stale/);
    apply(batch);
    expect(readFileSync(join(dir, "attachment"), "utf8")).toBe("keep me");
    expect(v3.readBankV3(dir).knowledge.cite({ id: "CONTRIBUTION-TEST" }).sources).toEqual(["SOURCE-TEST"]);
  });

  it.each(["approved", "wording", "confirmed_at", "confirmation_hash", "confirmed_sources", "confirmed_field_sources"])(
    "refuses supplied %s", key => {
      copy();
      expect(() => preview({ create: [{ ...source, frontmatter: { ...source.frontmatter, [key]: "x" } }] })).toThrow(key);
    });

  it("retains stamps for added support and renews them for changed inherited support", () => {
    apply({ create: [person, source] });
    const read = () => v3.readBankV3(dir).knowledge.cite({ id: "PERSON", path: "name" });
    const first = read().confirmationHash;
    const second = { ...source, frontmatter: { ...source.frontmatter, id: "SOURCE-SECOND" } };
    const supported = { ...person, frontmatter: { ...person.frontmatter, sources: ["SOURCE-TEST", "SOURCE-SECOND"] } };
    apply({ create: [second], update: [supported] });
    expect(read().confirmationHash).toBe(first);
    apply({ update: [person] });
    expect(read().confirmationHash).toBe(first);
    const update = [{ ...person, frontmatter: { ...supported.frontmatter, field_sources: { name: ["SOURCE-SECOND"] } } }];
    expect(preview({ update }).review[0]?.confirmation).toBe("new");
    apply({ update });
    expect(read().confirmationHash).not.toBe(first);
    expect(read().sources).toEqual(["SOURCE-SECOND"]);
  });

  it("reports earlier positions and preserves both views", () => {
    copy();
    const earlier = "PERSPECTIVE-RETRY-LESSON";
    const next = { frontmatter: { kind: "perspective", id: "PERSPECTIVE-RETRY-UPDATE",
      supersedes: earlier, type: "lesson", valid_from: "2025-08",
      sources: ["SOURCE-DISPATCH-INTERVIEW"], disclosure: "private" }, body: "I now start with the retry schedule." };
    const input = { create: [next] };
    expect(preview(input).affected).toContain(earlier);
    apply(input);
    const { knowledge } = v3.readBankV3(dir);
    expect(knowledge.cite({ id: earlier }, "2025-06-01").validity).toBe("applicable");
    expect(knowledge.cite({ id: earlier }, "2026-01-01").validity).toBe("inactive");
    expect(preview({ delete: [next.frontmatter.id] }).affected).toContain(earlier);
  });

  it("can replace a Source and remove the old one in the same reviewed batch", () => {
    apply({ create: [person, source] });
    const newId = "SOURCE-REPLACEMENT";
    const input = { create: [{ ...source, frontmatter: { ...source.frontmatter, id: newId } }],
      update: [{ ...person, frontmatter: { ...person.frontmatter, sources: [newId] } }], delete: ["SOURCE-TEST"] };
    expect(preview(input).citations).toContainEqual({ from: "PERSON", field: "sources", to: "SOURCE-TEST" });
    apply(input);
    expect(v3.readBankV3(dir).knowledge.cite({ id: "PERSON" }).sources).toEqual([newId]);
  });

  it("shows indirect impact, blocks dangling links and reserves removed IDs and local keys", () => {
    copy();
    const role = "ROLE-ACME-2024";
    expect(() => preview({ delete: [role] })).toThrow(/ENGAGEMENT-DISPATCH/);
    const old = v3.readBankV3(dir).knowledge.get(role);
    const { confirmed_at, confirmation_hash, confirmed_sources, ...fields } = old.frontmatter as v3.Entity<"role">["frontmatter"];
    const update = [{ frontmatter: { ...fields, title: "Consultant" }, body: "" }];
    const result = preview({ update });
    expect(result.review[0]?.fields).toEqual(["title"]);
    expect(result.citations.some(l => l.from === "CONTRIBUTION-RETRY-REVIEW")).toBe(true);
    expect(result.sources).toHaveLength(1);
    apply({ update });
    apply(batch);
    apply({ delete: ["SOURCE-TEST", "CONTRIBUTION-TEST"] });
    expect(() => preview(batch)).toThrow(/Retired/);
    const skill = { frontmatter: { kind: "skill", id: "SKILL-TEST", name: "Demo", disclosure: "private", sources: fields.sources }, body: "" };
    const used = { ...skill, frontmatter: { ...skill.frontmatter, usage: { demo: { description: "Test" } } } };
    apply({ create: [used] });
    apply({ update: [skill] });
    expect(() => preview({ update: [used] })).toThrow(/usage.demo/);
  });
});

describe("bank CLI", () => {
  it("previews, confirms, shows, checks, counts and formats without changing stamps", () => {
    copy();
    const file = join(root, "proposal.json");
    writeFileSync(file, JSON.stringify(batch));
    const { token } = JSON.parse(run("preview", "--from", file).stdout);
    const args = ["apply", "--from", file, "--preview", token];
    expect(run(...args).status).toBe(1);
    expect(run(...args, "--confirmed-by-user").status).toBe(0);
    const name = join(dir, "person.md");
    const text = readFileSync(name, "utf8");
    writeFileSync(name, text.replace("kind: person", "kind: person # comment"));
    const before = fingerprint(dir);
    expect(JSON.parse(run("show", "PERSON").stdout).frontmatter.id).toBe("PERSON");
    expect(JSON.parse(run("stats", "--json").stdout).entities).toBe(16);
    expect(run("check", "--strict").status).toBe(0);
    expect(fingerprint(dir)).toBe(before);
    expect(run("fmt").status).toBe(0);
    expect(readFileSync(name, "utf8")).toBe(text);
    expect(run("fmt").stdout).toContain("0 of");
    writeFileSync(name, text.replace("Alex Example", "Invalid"));
    expect(JSON.parse(run("check", "--json").stdout).errors).toBe(1);
    expect(run("fmt").status).toBe(1);
    expect(() => readVersionedBank(dir)).toThrow(/confirmation_hash/);
  }, 20000);

  it("refuses legacy conversion of a versioned bank before creating output", () => {
    copy();
    const out = join(root, "conversion");
    const result = run("convert", "--to", out);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/legacy banks only/);
    expect(existsSync(out)).toBe(false);
  });

  it.each(["init", "convert"])("rejects %s destinations inside a bank before writing", command => {
    copy();
    const alias = join(root, "alias");
    symlinkSync(join(dir, "roles"), alias);
    const legacy = join(import.meta.dirname, "fixtures/sample-bank");
    const before = fingerprint(dir);
    for (const target of [join(dir, "new"), join(alias, "missing", "new")]) {
      const args = command === "init" ? ["init", target] : ["convert", "--bank", legacy, "--to", target];
      const result = spawnSync(process.execPath, ["--import", "tsx", cli, ...args], { encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/nested bank/);
      expect(fingerprint(dir)).toBe(before);
      expect(v3.readBankV3(dir).entities).toHaveLength(14);
    }
  });

  it("preserves private and shared modes through both apply and fmt", () => {
    copy();
    const personPath = join(dir, "person.md");
    const paths = [dir, join(dir, "sources"), join(dir, "claims"), personPath];
    const modes = [0o700, 0o700, 0o750, 0o640];
    paths.forEach((path, i) => chmodSync(path, modes[i]!));
    const readModes = () => paths.map(path => statSync(path).mode & 0o777);
    apply(batch);
    expect(readModes()).toEqual(modes);
    expect(statSync(join(dir, "sources/SOURCE-TEST.md")).mode & 0o777).toBe(0o600);
    writeFileSync(personPath, readFileSync(personPath, "utf8").replace("kind: person", "kind: person # comment"));
    expect(run("fmt").status).toBe(0);
    expect(readModes()).toEqual(modes);
  });

  it("refuses nested maintenance and leaves the inner bank alone", () => {
    copy();
    const nested = join(dir, "nested");
    cpSync(sample, nested, { recursive: true });
    const before = fingerprint(dir);
    expect(() => v3.previewProposal(nested, batch)).toThrow(/nested bank/);
    const fmt = spawnSync(process.execPath, ["--import", "tsx", cli, "fmt", "--bank", nested], { encoding: "utf8" });
    expect(fmt.status).toBe(1);
    expect(fmt.stderr).toMatch(/nested bank/);
    expect(() => recover(nested)).toThrow(/nested bank/);
    expect(fingerprint(dir)).toBe(before);
  });

  it.each([".", "roles", "person.md"])("rejects special permissions on %s before publication", name => {
    copy();
    const path = join(dir, name);
    const mode = statSync(path).mode & 0o777;
    chmodSync(path, mode | 0o1000);
    try {
      expect(() => preview(batch)).toThrow(/special permission/);
      expect(run("fmt").stderr).toMatch(/special permission/);
      expect(statSync(path).mode & 0o7777).toBe(mode | 0o1000);
      expect(readdirSync(root)).toEqual(["bank"]);
    } finally {
      chmodSync(path, mode);
    }
  });

  it("keeps v2 commands and rejects v3 proposals against v2", () => {
    cpSync(join(import.meta.dirname, "fixtures/sample-bank-v2"), dir, { recursive: true });
    const before = fingerprint(dir);
    expect(run("check", "--strict").status).toBe(0);
    expect(JSON.parse(run("stats", "--json").stdout).format).toBe("evidence-bank/2");
    expect(() => preview(batch)).toThrow(/format/);
    expect(fingerprint(dir)).toBe(before);
  });
});

// Exercise the real CLI in a separate process. Stop at filesystem boundaries
// without exposing crash switches in production code.
function interrupt(point: string, input: unknown = batch, token = preview(input).token) {
  const file = join(root, "batch.json");
  writeFileSync(file, JSON.stringify(input));
  const script = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const [cli, dir, file, token, point] = process.argv.slice(1);
    const copy = fs.cpSync;
    fs.cpSync = (from, to, options) => {
      if (point === "copying") {
        fs.writeFileSync(to, fs.readFileSync(from).subarray(0, 30));
        process.exit(71);
      }
      copy(from, to, options);
      if (point === "copied") process.exit(71);
    };
    const write = fs.writeFileSync;
    fs.writeFileSync = (path, ...args) => {
      if (typeof path === "string" && path.includes(".lock.tmp-") && point.startsWith("metadata")) {
        write(path, "{", args[1]);
        if (point === "metadata-error") throw Error("Injected failure");
        process.exit(71);
      }
      if (typeof path === "string" && path.includes(".stage-") && ["short", "disk-full"].includes(point)) {
        write(path, args[0].slice(0, 30), args[1]);
        if (point === "short") process.exit(71);
        throw Error("Injected failure: ENOSPC");
      }
      write(path, ...args);
      if (typeof path === "string" && path.includes(".stage-")) {
        if (point === "stage-crash") process.exit(71);
        if (point === "partial") throw Error("Injected failure");
        if (point === "edit") write(dir + "/outside-edit", "keep");
      }
    };
    const remove = fs.rmSync;
    fs.rmSync = (path, ...args) => {
      if (point === "cleanup-error" && path.includes(".backup-")) throw Error("Cleanup denied");
      if (point === "deleting" && path.includes(".backup-")) {
        fs.unlinkSync(path + "/person.md");
        process.exit(71);
      }
      remove(path, ...args);
    };
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (from === dir && point === "before") process.exit(71);
      if (to === dir && from.includes(".stage-") && point === "failure") throw Error("Injected failure");
      rename(from, to);
      if (from === dir && point === "between") process.exit(71);
      if (to === dir && (point === "after" || point === "restored")) process.exit(71);
    };
    const unlink = fs.unlinkSync;
    fs.unlinkSync = path => {
      if (path === dir + ".lock" && point === "cleanup") process.exit(71);
      unlink(path);
    };
    syncBuiltinESMExports();
    const action = point === "restored" ? ["recover"] : ["apply", "--from", file, "--preview", token, "--confirmed-by-user"];
    process.argv = [process.execPath, cli, ...action, "--bank", dir];
    await import(cli);
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, cli, dir, file, token, point], { encoding: "utf8" });
  if (point === "edit") expect(result.stderr).toContain("Unexpected");
  else if (point === "cleanup-error") expect(result.stderr).toMatch(/Bank published, cleanup incomplete.*Cleanup denied/);
  else if (["failure", "partial", "metadata-error", "disk-full"].includes(point)) {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Injected failure");
  } else expect(result.status, result.stderr).toBe(71);
  return token;
}

describe("whole-bank publication", () => {
  it.each(["apply", "failure", "deleting", "cleanup-error"])("handles read-only directories during %s", point => {
    copy();
    const paths = [dir, join(dir, "roles"), join(dir, "sources")];
    for (const path of paths.toReversed()) chmodSync(path, 0o500);
    try {
      if (point === "apply") apply(batch);
      else {
        interrupt(point);
        if (point !== "failure") expect(recover(dir)).toBe("completed");
      }
      expect(paths.map(path => statSync(path).mode & 0o777)).toEqual([0o500, 0o500, 0o500]);
      expect(v3.readBankV3(dir).entities).toHaveLength(point === "failure" ? 14 : 16);
      expect(readdirSync(root).filter(name => name.startsWith("bank."))).toEqual([]);
    } finally {
      for (const path of paths) if (existsSync(path)) chmodSync(path, 0o700);
    }
  });

  it("formats a read-only record without changing its permissions", () => {
    copy();
    const path = join(dir, "person.md");
    const text = readFileSync(path, "utf8");
    writeFileSync(path, text.replace("kind: person", "kind: person # comment"));
    chmodSync(path, 0o400);
    expect(run("fmt").status).toBe(0);
    expect(statSync(path).mode & 0o777).toBe(0o400);
    expect(readFileSync(path, "utf8")).toBe(text);
  });

  it("detects an outside edit during staging and leaves it untouched", () => {
    copy();
    interrupt("edit");
    expect(readFileSync(join(dir, "outside-edit"), "utf8")).toBe("keep");
    expect(existsSync(join(dir, "sources/SOURCE-TEST.md"))).toBe(false);
    expect(() => recover(dir)).toThrow(/Unexpected live bank/);
  });

  it.each(["partial", "failure", "disk-full"])("rolls back byte for byte on %s", point => {
    copy();
    const before = fingerprint(dir);
    interrupt(point);
    expect(fingerprint(dir)).toBe(before);
    expect(readdirSync(root).sort()).toEqual(["bank", "batch.json"]);
  });

  it.each(["metadata-error", "metadata-crash"])("never publishes an incomplete lock on %s", point => {
    copy();
    const before = fingerprint(dir);
    interrupt(point);
    expect(fingerprint(dir)).toBe(before);
    expect(recover(dir)).toBe("nothing to recover");
    apply(batch);
    expect(v3.readBankV3(dir).entities).toHaveLength(16);
  });

  it("rejects an incomplete lock of unknown origin", () => {
    copy();
    writeFileSync(dir + ".lock", "{");
    const before = fingerprint(root);
    expect(() => recover(dir)).toThrow();
    expect(fingerprint(root)).toBe(before);
  });

  it.each(["copying", "copied", "short", "stage-crash", "before", "between", "after", "deleting", "cleanup"])("recovers a process stopped at %s", point => {
    copy();
    const before = fingerprint(dir);
    const token = interrupt(point);
    expect(() => readVersionedBank(dir)).toThrow();
    expect(existsSync(dir + ".lock")).toBe(true);
    const complete = ["after", "cleanup", "deleting"].includes(point);
    expect(JSON.parse(run("recover").stdout).status).toBe(complete ? "completed" : "rolled back");
    expect(recover(dir)).toBe("nothing to recover");
    expect(readdirSync(root).sort()).toEqual(["bank", "batch.json"]);
    if (complete) {
      expect(() => applyProposal(dir, batch, token, true)).toThrow(/already exists/);
      expect(v3.readBankV3(dir).entities).toHaveLength(16);
    } else {
      expect(fingerprint(dir)).toBe(before);
      expect(v3.readBankV3(dir).entities).toHaveLength(14);
    }
  });

  it.each(["init", "convert"])("blocks %s under a missing bank between renames", command => {
    copy();
    const before = fingerprint(dir);
    interrupt("between");
    const lock = readFileSync(dir + ".lock", "utf8");
    const target = join(dir, "missing", "new");
    const legacy = join(import.meta.dirname, "fixtures/sample-bank");
    const args = command === "init" ? ["init", target] : ["convert", "--bank", legacy, "--to", target];
    const result = spawnSync(process.execPath, ["--import", "tsx", cli, ...args], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/bank recover/);
    expect(existsSync(dir)).toBe(false);
    expect(readFileSync(dir + ".lock", "utf8")).toBe(lock);
    expect(recover(dir)).toBe("rolled back");
    expect(fingerprint(dir)).toBe(before);
    expect(readdirSync(root).sort()).toEqual(["bank", "batch.json"]);
  });

  it.each(["init", "convert", "preview", "apply"])("blocks nested %s during interrupted first intake", command => {
    mkdirSync(dir);
    const before = fingerprint(dir);
    const target = join(dir, "new");
    const input = { create: [person, source] };
    const token = v3.previewProposal(target, input).token;
    interrupt("before", input);
    const lock = readFileSync(dir + ".lock", "utf8");
    const legacy = join(import.meta.dirname, "fixtures/sample-bank");
    const args = command === "init" ? [target]
      : command === "convert" ? ["--bank", legacy, "--to", target]
      : ["--bank", target, "--from", join(root, "batch.json")];
    if (command === "apply") args.push("--preview", token, "--confirmed-by-user");
    const result = spawnSync(process.execPath, ["--import", "tsx", cli, command, ...args], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/bank recover/);
    expect(readdirSync(dir)).toEqual([]);
    expect(readFileSync(dir + ".lock", "utf8")).toBe(lock);
    expect(recover(dir)).toBe("rolled back");
    expect(fingerprint(dir)).toBe(before);
    expect(readdirSync(root).sort()).toEqual(["bank", "batch.json"]);
  });

  it("refuses a linked bank root before reading or looking for a recovery lock", () => {
    copy();
    const actual = dir;
    const alias = join(root, "alias");
    symlinkSync(actual, alias);
    expect(() => v3.readBankV3(alias)).toThrow(/symbolic link/);
    expect(() => v3.previewProposal(alias, batch)).toThrow(/symbolic link/);
    interrupt("after");
    const lock = readFileSync(actual + ".lock", "utf8");
    expect(() => readVersionedBank(alias)).toThrow(/symbolic link/);
    for (const command of ["check", "recover"]) {
      const result = spawnSync(process.execPath, ["--import", "tsx", cli, command, "--bank", alias], { encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/symbolic link/);
      expect(readFileSync(actual + ".lock", "utf8")).toBe(lock);
    }
    expect(recover(actual)).toBe("completed");
    expect(v3.readBankV3(actual).entities).toHaveLength(16);
  });

  it("can resume a recovery killed just after restoring the backup", () => {
    copy();
    const before = fingerprint(dir);
    const token = interrupt("between");
    interrupt("restored", batch, token);
    expect(recover(dir)).toBe("rolled back");
    expect(fingerprint(dir)).toBe(before);
    expect(readdirSync(root).sort()).toEqual(["bank", "batch.json"]);
  });

  it.each([["before", "stage"], ["after", "backup"]])("preserves unexpected edits %s publication", (point, folder) => {
    copy();
    interrupt(point);
    const { id } = JSON.parse(readFileSync(dir + ".lock", "utf8"));
    writeFileSync(dir + "." + folder + "-" + id + "/person.md", "unexpected");
    const before = fingerprint(root);
    expect(() => recover(dir)).toThrow(/Unexpected recovery contents/);
    expect(fingerprint(root)).toBe(before);
  });

  it("rejects nested first intake if the outer bank publishes just before lock acquisition", () => {
    mkdirSync(dir);
    const inner = join(dir, "inner");
    const input = { create: [person, source] };
    const file = join(root, "batch.json");
    writeFileSync(file, JSON.stringify(input));
    const token = v3.previewProposal(inner, input).token;
    // Let the outer CLI finish after the inner writer's preflight, before its first write.
    const script = `
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      import { execFileSync } from "node:child_process";
      const [cli, outer, outerToken, file, inner, token] = process.argv.slice(1);
      const write = fs.writeFileSync;
      const args = ["apply", "--from", file, "--confirmed-by-user"];
      fs.writeFileSync = (path, ...rest) => {
        if (String(path).startsWith(inner + ".lock.tmp-")) {
          execFileSync(process.execPath, ["--import", "tsx", cli, ...args, "--bank", outer, "--preview", outerToken]);
        }
        write(path, ...rest);
      };
      syncBuiltinESMExports();
      process.argv = [process.execPath, cli, ...args, "--bank", inner, "--preview", token];
      await import(cli);
    `;
    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script,
      cli, dir, preview(input).token, file, inner, token], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/nested bank/);
    expect(readdirSync(dir).sort()).toEqual(["bank.md", "person.md", "sources"]);
    expect(v3.readBankV3(dir).entities).toHaveLength(2);
  });

  it("reports uncertain ownership of an unrelated ancestor lock and preserves it", () => {
    const parent = join(root, "workspace");
    const lock = parent + ".lock";
    dir = join(parent, "bank");
    copy();
    writeFileSync(lock, "another tool");
    const before = fingerprint(root);
    for (const action of [() => preview(batch), () => recover(dir)]) {
      expect(action).toThrow(/unknown owner.*workspace\.lock/i);
    }
    expect(fingerprint(root)).toBe(before);
  });

  it("allows only one of two concurrent CLI writers to publish", async () => {
    copy();
    const file = join(root, "proposal.json");
    writeFileSync(file, JSON.stringify(batch));
    const args = ["apply", "--from", file, "--preview", preview(batch).token, "--confirmed-by-user", "--bank", dir];
    // Hold the first real process at the lock until the competing command exits.
    const script = `
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const link = fs.linkSync;
      fs.linkSync = (...args) => {
        link(...args);
        process.stdout.write("locked");
        fs.readSync(0, Buffer.alloc(1));
      };
      syncBuiltinESMExports();
      await import(process.argv[1]);
    `;
    const first = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, cli, ...args]);
    const exit = new Promise(resolve => first.once("exit", resolve));
    try {
      const ready = await Promise.race([exit, new Promise(resolve => first.stdout.once("data", resolve))]);
      expect(String(ready)).toBe("locked");
      const second = run(...args.slice(0, -2));
      expect(second.status).toBe(1);
      expect(second.stderr).toMatch(/locked/i);
    } finally {
      first.stdin.end("x");
    }
    expect(await exit).toBe(0);
    expect(v3.readBankV3(dir).entities).toHaveLength(16);
  }, 10000);

  it("refuses a live writer, concurrent recovery and changes of uncertain origin", () => {
    copy();
    interrupt("after");
    const lock = dir + ".lock";
    const contents = readFileSync(lock, "utf8");
    writeFileSync(lock, JSON.stringify({ ...JSON.parse(contents), pid: process.pid }));
    expect(() => recover(dir)).toThrow(/still running/);
    expect(() => apply(batch)).toThrow(/locked/);
    writeFileSync(lock, contents);
    const guard = lock + ".recover-" + JSON.parse(contents).id + "-0";
    writeFileSync(guard, String(process.pid));
    expect(() => recover(dir)).toThrow(/still running/);
    rmSync(guard);
    writeFileSync(join(dir, "unexpected"), "independent edit");
    const before = fingerprint(root);
    expect(() => recover(dir)).toThrow(/Unexpected live bank/);
    expect(fingerprint(root)).toBe(before);
  });
});
