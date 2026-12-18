import { randomUUID } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { z } from "zod";
import { checkLocation } from "../bank-location.ts";
import { FORMAT as sourceFormat } from "../bank-v2/kinds.ts";
import { FORMAT as targetFormat } from "../bank-v3/schemas.ts";
import { exclusive, fingerprint, recoveryGuard, requireStopped } from "../bank-v3/transaction.ts";
import { dataFolder } from "../data-folder.ts";
import { SUITE_ROOT } from "../data-root.ts";
import { checksum, encode, scan, requireValid, type Scan } from "./inventory.ts";
import type { Decisions, Operation, Preview } from "./plan.ts";
import type { Candidate } from "./candidate.ts";

const contract = { format: "bank-rehearsal/1", tool: 1, mapping: 1, sourceFormat, targetFormat };
export type State = typeof contract & {
  root: string; input: Scan; snapshot: string; plan: Operation[]; decisions: Decisions;
  mappings?: Preview["mappings"]; operations?: Record<string, string>;
  candidate?: Candidate; report?: { passed: boolean; token: string; issues: string[] };
  selection: "original" | "candidate"; previous?: string; event: string;
  preserved?: { bank: string; changed: boolean; digest: string };
};

export function paths(workspace: string) {
  const parent = realpathSync(dirname(resolve(workspace)));
  const root = join(parent, resolve(workspace).split(sep).at(-1)!);
  if (![tmpdir(), "/tmp"].some(dir => parent === realpathSync(dir) || parent.startsWith(realpathSync(dir) + sep))
    || root === SUITE_ROOT || root.startsWith(SUITE_ROOT + sep)) throw new Error("Use a new private temporary rehearsal directory");
  checkLocation(root);
  const work = join(root, "migration");
  return { root, work, source: dataFolder(join(root, "original")).bank,
    manifest: join(work, "manifest.json"), lock: join(work, "writer.lock") };
}
export type Paths = ReturnType<typeof paths>;

export function regular(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("Expected private regular file " + file);
  return readFileSync(file, "utf8");
}

function envelope(state: State) {
  return encode({ state, digest: checksum(state) }) + "\n";
}

export function load(p: Paths): State {
  for (const dir of [p.root, p.work, dirname(p.source), p.source]) {
    if (!lstatSync(dir).isDirectory()) throw new Error("Not a rehearsal directory");
  }
  const { state, digest } = JSON.parse(regular(p.manifest));
  if (state.root !== p.root || checksum(state) !== digest ||
    Object.entries(contract).some(([k, v]) => state[k] !== v)) throw new Error("Invalid rehearsal manifest");
  if (dirname(state.snapshot) !== p.work || !/^snapshot-[a-f0-9-]{36}$/.test(state.snapshot.slice(p.work.length + 1)))
    throw new Error("Invalid snapshot location");
  return state;
}

export function snapshot(p: Paths, guard: () => void) {
  const path = join(p.work, "snapshot-" + randomUUID());
  guard();
  cpSync(p.source, path, { recursive: true, errorOnExist: true, force: false, filter: () => { guard(); return true; } });
  guard();
  if (fingerprint(path) !== fingerprint(p.source)) throw new Error("Snapshot mismatch");
  return path;
}

export function init(p: Paths) {
  const fixture = join(SUITE_ROOT, "packages/core/test/fixtures/sample-bank-v2");
  const baseline = fingerprint(fixture);
  mkdirSync(p.root, { mode: 0o700 });
  mkdirSync(p.work, { mode: 0o700 });
  cpSync(fixture, p.source, { recursive: true });
  const input = scan(p.source);
  requireValid(input);
  const guard = () => { if (fingerprint(p.source) !== baseline) throw new Error("Fixture drift"); };
  const state: State = { ...contract, root: p.root, input, snapshot: snapshot(p, guard),
    plan: [], decisions: {}, selection: "original", event: "init" };
  guard();
  writeFileSync(p.manifest, envelope(state), { flag: "wx", mode: 0o600 });
  return { workspace: p.root, bank: p.source, manifest: p.manifest };
}

export function recover(p: Paths) {
  load(p);
  if (!existsSync(p.lock)) return "No interrupted writer";
  const owner = z.strictObject({ pid: z.number().int().positive(), id: z.uuid() }).parse(JSON.parse(readFileSync(p.lock, "utf8")));
  requireStopped(owner.pid);
  const release = recoveryGuard(p.lock, owner.id);
  try {
    if (JSON.parse(readFileSync(p.lock, "utf8")).id !== owner.id) throw new Error("Writer changed");
    unlinkSync(p.lock);
    return "Writer released. Last published manifest retained. Retry interrupted operation.";
  } finally { release(); }
}

// Only the final rename publishes a generation. Interrupted copies are detached
// and never reused. Each prior manifest remains independently inspectable.
export function update<T>(p: Paths, before: State, version: string, event: string,
  change: (state: State, guard: () => void) => T, beforePublish?: (state: State) => void) {
  const previous = checksum(before);
  const guard = () => {
    if (checksum(load(p)) !== previous || fingerprint(p.source) !== version) throw new Error("Input or manifest drift");
  };
  guard();
  exclusive(p.lock, encode({ pid: process.pid, id: randomUUID() }));
  try {
    guard();
    const next = structuredClone(before);
    next.previous = previous;
    next.event = event;
    const result = change(next, guard);
    const archive = join(p.work, previous + ".json");
    guard();
    if (!existsSync(archive)) exclusive(archive, envelope(before));
    if (regular(archive) !== envelope(before)) throw new Error("History mismatch");
    const temp = p.manifest + "." + randomUUID();
    guard();
    writeFileSync(temp, envelope(next), { flag: "wx", mode: 0o600, flush: true });
    if (regular(temp) !== envelope(next)) throw new Error("Manifest write failed");
    guard();
    beforePublish?.(next);
    guard();
    renameSync(temp, p.manifest);
    return result;
  } finally { unlinkSync(p.lock); }
}
