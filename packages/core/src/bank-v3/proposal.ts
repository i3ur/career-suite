import { existsSync, lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { entryIds, readBankV3, retiredFile } from "./bank.ts";
import { confirmationFields, sortedMaps } from "./confirmation.ts";
import { entityPath, serializeChecked, validate } from "./file.ts";
import { indexValidated } from "./knowledge.ts";
import { FORMAT, evidence, type Entity } from "./schemas.ts";
import { checkLocation } from "../bank-location.ts";
import { digest, fingerprint, hash, inventory, publish, type Changes } from "./transaction.ts";

export const draft = z.strictObject({
  frontmatter: z.looseObject({ id: z.string(), kind: z.string(), ...evidence, sources: evidence.sources.optional() }), body: z.string(),
});
const proposal = z.strictObject({
  create: z.array(draft).default([]), update: z.array(draft).default([]), delete: z.array(z.string()).default([]),
});
type Draft = z.infer<typeof draft>;
const stampKeys = ["confirmed_at", "confirmation_hash", "confirmed_sources", "confirmed_field_sources"];

export function unstamped(entity: Entity) {
  const frontmatter = Object.fromEntries(Object.entries(entity.frontmatter).filter(([key]) => !stampKeys.includes(key)));
  return { frontmatter, body: entity.body };
}

// Validate the proposed facts once. Retain the old stamp only if it still covers them.
export function prepare(input: Draft, old: Entity | undefined, today: string) {
  const f = input.frontmatter;
  for (const key of [...stampKeys, "approved", "wording"]) {
    if (Object.hasOwn(f, key)) throw new Error(`${f.id}: cannot supply ${key}`);
  }
  const stamp = confirmationFields(f, input.body, today, old?.frontmatter);
  return validate({ frontmatter: { ...f, ...stamp }, body: input.body }, f.id);
}

function changedFields(before: unknown, after: unknown, path = ""): string[] {
  if (isDeepStrictEqual(before, after)) return [];
  const map = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!map(before) || !map(after)) return [path];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key =>
    changedFields(before[key], after[key], path ? path + "." + key : key));
}

function plan(directory: string, input: unknown) {
  const dir = resolve(directory);
  checkLocation(dir);
  if (existsSync(dir + ".lock")) throw new Error("Bank locked. Retry or use bank recover.");
  const original = fingerprint(dir);
  const initial = original === "absent" || !readdirSync(dir).length;
  const bank = initial ? undefined : readBankV3(dir);
  const current = new Map(bank?.entities.map(e => [e.frontmatter.id, e]));
  const records = new Map(current);
  const batch = proposal.parse(input);
  const changes: Changes = new Map();
  if (initial) changes.set("bank.md", `---\nformat: ${FORMAT}\n---\n`);
  const retired = new Set(bank?.retired);
  const previousSize = retired.size;
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set<string>();
  const review = [];
  for (const action of ["create", "update", "delete"] as const) {
    for (const item of batch[action]) {
      const id = typeof item === "string" ? item : item.frontmatter.id;
      if (seen.has(id)) throw new Error(`Duplicate operation for ${id}`);
      seen.add(id);
      const old = records.get(id);
      if (action === "create" && old) throw new Error(`${id} already exists`);
      if (action !== "create" && !old) throw new Error(`Missing record ${id}`);
      const next = typeof item === "string" ? undefined : prepare(item, old, today);
      const keys = entryIds(next);
      for (const key of [id, ...keys]) if (retired.has(key)) throw new Error(`Retired ID or key: ${key}`);
      for (const key of entryIds(old)) if (!keys.includes(key)) retired.add(key);
      if (next) {
        const path = entityPath(next);
        if (!old && lstatSync(join(dir, path), { throwIfNoEntry: false })) {
          throw new Error(`${id}: destination already exists: ${path}`);
        }
        records.set(id, next);
        changes.set(path, serializeChecked(next));
      } else {
        records.delete(id);
        retired.add(id);
        changes.set(entityPath(old!), null);
      }
      const before = old && unstamped(old);
      const after = next && unstamped(next);
      const fields = changedFields(before?.frontmatter ?? {}, after?.frontmatter ?? {});
      if (before?.body !== after?.body) fields.push("body");
      if (!fields.length) throw new Error(`${id}: no change`);
      review.push({ action, id, fields, before, after,
        confirmation: !next ? "delete" : old?.frontmatter.confirmation_hash === next.frontmatter.confirmation_hash ? "retain" : "new" });
    }
  }
  if (!seen.size) throw new Error("Empty proposal");
  if (previousSize !== retired.size) changes.set(retiredFile, JSON.stringify([...retired].sort(), null, 2) + "\n");

  const affected = new Set(seen);
  const citations = [];
  for (const id of affected) {
    // A successor changes citations to earlier positions, too.
    for (const record of [current.get(id), records.get(id)]) {
      const f = record?.frontmatter;
      if (f && "supersedes" in f && f.supersedes) affected.add(f.supersedes);
    }
    for (const link of bank?.knowledge.linksTo(id) ?? []) {
      citations.push(link);
      affected.add(link.from);
    }
  }
  const dangling = citations.filter(link => !records.has(link.to) && !seen.has(link.from));
  if (dangling.length) throw new Error("Broken references: " + JSON.stringify(dangling));
  const knowledge = indexValidated([...records.values()]);
  const sources = new Set<string>();
  const context = [];
  for (const id of seen) {
    const previous = current.get(id);
    for (const entity of [previous, records.get(id)]) {
      const f = entity?.frontmatter;
      if (f && f.kind !== "source") for (const source of f.sources) if (!seen.has(source)) sources.add(source);
    }
    if (records.has(id)) context.push({ id, links: knowledge.linksFrom(id), context: knowledge.context(id) });
  }
  const snapshot = inventory(dir);
  if (original !== digest(snapshot)) throw new Error("Bank changed during preview");
  const preview = { dir, original, review, affected: [...affected], citations, context,
    sources: [...sources].map(id => unstamped(knowledge.get(id))) };
  const token = hash(JSON.stringify(sortedMaps({ preview, input })));
  return { preview: { ...preview, token }, snapshot, changes };
}

export function previewProposal(dir: string, input: unknown) {
  return plan(dir, input).preview;
}

export function applyProposal(dir: string, input: unknown, token: string, confirmed: boolean) {
  if (confirmed !== true) throw new Error("Explicit --confirmed-by-user required");
  const { preview, snapshot, changes } = plan(dir, input);
  if (preview.token !== token) throw new Error("Stale preview. Review the current proposal and bank again.");
  publish(preview.dir, snapshot, changes);
  return preview.review.map(change => change.id);
}
