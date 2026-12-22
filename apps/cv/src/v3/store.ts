import { createHash, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataRootOf, resultFolder, TARGET_ID, type v3 } from "@career/core";
import { GapError } from "@career/gap-checker";
import { z } from "zod";
import type { DraftDeps } from "../draft.ts";

export function digest(value: unknown): string {
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, sort(child)]));
  };
  return createHash("sha256").update(JSON.stringify(sort(value)) ?? "undefined").digest("hex");
}

export function validTarget(target: string) {
  if (!TARGET_ID.test(target)) throw new GapError("Give a job or Setup ID.", 400);
  return target;
}

export function locations(deps: DraftDeps) {
  const root = resultFolder(deps.cvsDir(), 3);
  return {
    root,
    data: dataRootOf(deps.cvsDir()),
    setups: join(root, "setups"),
    wordings: join(root, "wordings.json"),
    declines: join(root, "learn-declined.json"),
    draft: (target: string) => join(root, validTarget(target), "draft.json"),
    review: (target: string) => join(root, validTarget(target), "review.json"),
    revision: (target: string, revision: number) => {
      if (!Number.isSafeInteger(revision) || revision < 1) throw new GapError("Give a positive revision number.", 400);
      return join(root, validTarget(target), "revisions", String(revision));
    },
    revisions: (target: string) => join(root, validTarget(target), "revisions"),
  };
}

export function bankV3(deps: DraftDeps): v3.Snapshot | undefined {
  const selected = deps.readSelectedBank?.();
  return selected?.format === "evidence-bank/3" ? selected.bank : undefined;
}

export function read<T>(path: string): T | undefined {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as T : undefined;
}

export function write(path: string, value: unknown, options: { create?: boolean; previous?: unknown } = {}): void {
  mkdirSync(dirname(path), { mode: 0o700, recursive: true });
  const tmp = path + "." + randomUUID();
  const lock = path + ".lock";
  const compare = Object.hasOwn(options, "previous");
  if (compare) {
    try { writeFileSync(lock, String(process.pid), { mode: 0o600, flag: "wx" }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = Number(readFileSync(lock, "utf8"));
      const busy = new GapError("Another CV update is publishing. Retry after it finishes.", 409);
      if (!Number.isSafeInteger(owner) || owner <= 0) throw busy;
      try { process.kill(owner, 0); }
      catch (reason) {
        if ((reason as NodeJS.ErrnoException).code !== "ESRCH") throw busy;
        // Only one contender may retire this dead owner's lock.
        const recovery = lock + ".recover-" + owner;
        try { linkSync(lock, recovery); } catch { throw busy; }
        try {
          if (Number(readFileSync(lock, "utf8")) !== owner) throw busy;
          unlinkSync(lock);
        } finally { unlinkSync(recovery); }
        return write(path, value, options);
      }
      throw busy;
    }
  }
  try {
    if (compare && digest(read(path)) !== digest(options.previous)) throw new GapError("This CV data changed. Reload and retry.", 409);
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    if (options.create) linkSync(tmp, path);
    else renameSync(tmp, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new GapError("This CV record already exists.", 409);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
    if (compare) unlinkSync(lock);
  }
}

export function children(path: string) {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }) : [];
}

export const recordId = z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/);
export const citationSchema = z.strictObject({
  id: recordId,
  path: z.string().regex(/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/).optional(),
});
export const citationKey = ({ id, path }: v3.Citation) => path && path !== "body" ? id + "." + path : id;

export function keyCitation(key: string): v3.Citation {
  const [id, ...path] = key.split(".");
  return citationSchema.parse({ id, ...(path.length ? { path: path.join(".") } : {}) });
}

export function plainLine(value: unknown, limit = 600): string {
  if (typeof value !== "string" || value.length > limit || /[\r\n]|<!--|-->/.test(value) || /^\s*(#|- )/.test(value))
    throw new GapError("Use one plain line of CV text.", 400);
  return value.trim();
}
