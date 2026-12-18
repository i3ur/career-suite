import { createHash, randomUUID } from "node:crypto";
import {
  accessSync, chmodSync, constants, cpSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  renameSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { z } from "zod";
import { checkLocation } from "../bank-location.ts";
import { readSnapshot } from "./bank.ts";

export const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export type Changes = Map<string, string | null>;
const entrySchema = z.strictObject({ mode: z.number().int().min(0).max(0o777), hash: z.string().regex(/^[a-f0-9]{64}$/).optional() });
type Inventory = Map<string, z.infer<typeof entrySchema>>;

function accessMode(mode: number, path: string) {
  if (mode & 0o7000) throw new Error(`Unsupported special permission bits at ${path}`);
  return mode & 0o777;
}

// Include root and nested permissions, empty directories and opaque attachments.
export function inventory(dir: string) {
  const files: Inventory = new Map();
  const root = lstatSync(dir, { throwIfNoEntry: false });
  if (!root) return files;
  if (!root.isDirectory()) throw new Error(`Expected a bank directory: ${dir}`);
  files.set(".", { mode: accessMode(root.mode, dir) });
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name);
    const key = relative(dir, file).split(sep).join("/");
    const stat = lstatSync(file);
    const mode = accessMode(stat.mode, file);
    if (stat.isDirectory()) files.set(key, { mode });
    else if (stat.isFile()) files.set(key, { mode, hash: hash(readFileSync(file)) });
    else throw new Error(`Unsupported link or special file: ${key}`);
  }
  return files;
}

export function digest(files: Inventory) {
  return files.size ? hash(JSON.stringify([...files.keys()].sort().map(key => [key, files.get(key)]))) : "absent";
}

export const fingerprint = (dir: string) => digest(inventory(dir));

function planned(original: Inventory, changes: Changes) {
  const files = new Map(original);
  for (const [file, text] of changes) {
    if (text === null) files.delete(file);
    else {
      const mode = original.get(file)?.mode ?? 0o600;
      files.set(file, { mode, hash: hash(text) });
      for (let parent = dirname(file); !files.has(parent); parent = dirname(parent)) {
        files.set(parent, { mode: 0o700 });
      }
    }
  }
  return files;
}

// Publish a fully written file exclusively. A crash before linkSync leaves
// only an inert private temporary file, never a partial lock.
export function exclusive(path: string, content: string) {
  const temp = path + ".tmp-" + randomUUID();
  try {
    writeFileSync(temp, content, { flag: "wx", mode: 0o600 });
    linkSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

const entries = z.array(z.tuple([z.string(), entrySchema]));
const journal = z.strictObject({
  dir: z.string(), pid: z.number().int().positive(), created: z.iso.datetime(), id: z.uuid(),
  original: z.string(), expected: z.string(), before: entries, after: entries,
});
type Journal = z.infer<typeof journal>;
function paths({ dir, id }: Journal) {
  return { stage: dir + ".stage-" + id, backup: dir + ".backup-" + id, lock: dir + ".lock", partial: ".partial-" + id };
}

export function requireStopped(pid: number) {
  try {
    process.kill(pid, 0);
    throw new Error("Bank writer or recovery is still running");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

// A dead recovery owner keeps its slot. Competing retries contend for the
// next exclusive slot, so neither can unlink the other's live guard.
export function recoveryGuard(lock: string, id: string) {
  const slots: string[] = [];
  for (;;) {
    const path = lock + ".recover-" + id + "-" + slots.length;
    slots.push(path);
    try {
      exclusive(path, String(process.pid));
      return () => { for (const slot of slots.reverse()) unlinkSync(slot); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      requireStopped(z.coerce.number().int().positive().parse(readFileSync(path, "utf8")));
    }
  }
}

function verify(dir: string, version: string) {
  if (fingerprint(dir) !== version) throw new Error(`Unexpected bank changes at ${dir}. Inspect before recovery.`);
}

// The only unfinished file is the transaction's private scratch file.
// Directory cleanup may itself have stopped after granting owner access.
function verifyRemainder(files: Inventory, expected: Inventory, partial?: string) {
  for (const [key, value] of files) {
    if (key === partial && value.hash) continue;
    const target = expected.get(key);
    if (target && target.hash === value.hash) {
      if (value.mode === target.mode) continue;
      if (!value.hash && (value.mode === (target.mode | 0o700) || (partial && value.mode === 0o700))) continue;
    }
    throw new Error(`Unexpected recovery contents at ${key}. Inspect before recovery.`);
  }
}

// Only ever called for a verified, detached stage or backup.
function discard(dir: string, files: Inventory) {
  if (!files.size) return;
  for (const [key, entry] of files) {
    if (entry.hash || (entry.mode & 0o700) === 0o700) continue;
    const path = join(dir, key);
    if (lstatSync(path).uid === process.getuid?.()) chmodSync(path, entry.mode | 0o700);
  }
  rmSync(dir, { recursive: true });
}

function rollback(record: Journal) {
  const { dir, original } = record;
  const { stage, backup, lock, partial } = paths(record);
  const remaining = inventory(stage);
  verifyRemainder(remaining, new Map(record.after), partial);
  if (existsSync(backup)) {
    verify(backup, original);
    if (existsSync(dir)) throw new Error("Unexpected live bank. Inspect before recovery.");
    renameSync(backup, dir);
  }
  if (fingerprint(dir) !== original) throw new Error("Unexpected live bank. Inspect before recovery.");
  discard(stage, remaining);
  unlinkSync(lock);
  return "rolled back";
}

function complete(record: Journal) {
  const { stage, backup, lock } = paths(record);
  if (existsSync(stage)) throw new Error("Unexpected staging directory");
  const remaining = inventory(backup);
  verifyRemainder(remaining, new Map(record.before));
  discard(backup, remaining);
  unlinkSync(lock);
  return "completed";
}

export function recover(dir: string) {
  checkLocation(dir);
  const lock = dir + ".lock";
  if (!existsSync(lock)) return "nothing to recover";
  if (!lstatSync(lock).isFile()) throw new Error("Uncertain lock ownership");
  const text = readFileSync(lock, "utf8");
  const record = journal.parse(JSON.parse(text));
  if (record.dir !== dir || record.original === record.expected ||
      digest(new Map(record.before)) !== record.original || digest(new Map(record.after)) !== record.expected) {
    throw new Error("Uncertain lock ownership");
  }
  requireStopped(record.pid);
  const release = recoveryGuard(lock, record.id);
  try {
    if (!existsSync(lock)) return "nothing to recover";
    if (readFileSync(lock, "utf8") !== text) throw new Error("Bank writer changed");
    if (fingerprint(dir) !== record.expected) return rollback(record);
    readSnapshot(dir);
    return complete(record);
  } finally {
    release();
  }
}

function stageCopy(record: Journal, after: Inventory, changes: Changes) {
  const { stage, partial } = paths(record);
  const scratch = join(stage, partial);
  mkdirSync(stage, { mode: 0o700 });
  // Build just the final tree. A short write never gets a record's filename.
  for (const [key, entry] of after) {
    const target = join(stage, key);
    if (!entry.hash) {
      mkdirSync(target, { recursive: true, mode: 0o700 });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const text = changes.get(key);
    if (text == null) cpSync(join(record.dir, key), scratch, { preserveTimestamps: true, force: false, errorOnExist: true });
    else writeFileSync(scratch, text, { flag: "wx", mode: 0o600 });
    chmodSync(scratch, entry.mode);
    renameSync(scratch, target);
  }
  for (const [key, entry] of after) {
    if (!entry.hash && key !== ".") chmodSync(join(stage, key), entry.mode);
  }
  chmodSync(stage, after.get(".")!.mode);
}

export function publish(dir: string, before: Inventory, changes: Changes) {
  checkLocation(dir);
  const original = digest(before);
  const after = planned(before, changes);
  const expected = digest(after);
  if (expected === original) return;
  const record = { dir, original, expected, pid: process.pid, created: new Date().toISOString(), id: randomUUID(),
    before: [...before], after: [...after] };
  const { lock, stage, backup, partial } = paths(record);
  if (after.has(partial)) throw new Error("Staging filename collision");
  // A copy becomes ours. Its owner must be able to read it for verification.
  // Non-owned original directories must already allow backup cleanup.
  for (const [key, entry] of before) {
    const required = entry.hash ? 0o400 : 0o500;
    if ((entry.mode & required) !== required) throw new Error(`Insufficient owner permissions for staged copy of ${key}`);
    const path = join(dir, key);
    if (!entry.hash && lstatSync(path).uid !== process.getuid?.()) accessSync(path, constants.W_OK | constants.X_OK);
  }
  exclusive(lock, JSON.stringify(record));
  try {
    // An outer bank may have published since preflight without changing this directory.
    checkLocation(dir);
    verify(dir, original);
  } catch (error) {
    unlinkSync(lock);
    throw error;
  }
  try {
    stageCopy(record, after, changes);
    verify(stage, expected);
    readSnapshot(stage);
    verify(dir, original);
    if (before.size) renameSync(dir, backup);
    renameSync(stage, dir);
  } catch (error) {
    rollback(record);
    throw error;
  }
  verify(dir, expected);
  try {
    complete(record);
  } catch (error) {
    throw new Error(`Bank published, cleanup incomplete. Run bank recover. ${(error as Error).message}`);
  }
}
