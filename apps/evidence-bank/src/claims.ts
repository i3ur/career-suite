/**
 * The Claim browser's reads and writes on a Bank v2 folder. Every write goes
 * through `serializeEntity`/`writeEntity`, names the revision the page read,
 * and is refused when the file changed since.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { dataFolder, fieldListKeepEmpty, fieldString, v2 } from "@career/core";
import type { Approval, ClaimEdit, ClaimsResponse, ClaimView, DeleteResult, EntityRef, Link, UsageResponse } from "./view.ts";

type Entity = v2.Entity;

/** A problem the page shows as it is, with the HTTP status to answer with. */
export class BankError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/**
 * Fields that hold links to other entities. `links`, and `role`/`stack` on a
 * Project, today; `role`, `used_at`, `projects` and `related` on a Claim after
 * the v3 migration. Reading all of them keeps the page working across it.
 */
export const LINK_FIELDS = ["role", "used_at", "projects", "related", "links", "stack"] as const;


export const revisionOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);

function linksOf(entity: Entity): Link[] {
  const out: Link[] = [];
  for (const field of LINK_FIELDS) for (const id of fieldListKeepEmpty(entity.fields[field])) if (!out.some((link) => link.id === id)) out.push({ id, field });
  return out;
}

function approvalOf(entity: Entity): Approval {
  const approved = fieldString(entity.fields.approved);
  if (!approved) return "none";
  return approved === v2.approvalHash(fieldString(entity.fields.statement) ?? "", fieldListKeepEmpty(entity.fields.wording)) ? "approved" : "changed";
}

function labelOf(entity: Entity): string {
  const f = entity.fields;
  switch (entity.kind) {
    case "claim":
      return fieldString(f.statement) ?? entity.id;
    case "role":
      return `${fieldString(f.employer) ?? "?"}: ${fieldString(f.title) ?? "?"} (${fieldString(f.start) ?? "?"} to ${fieldString(f.end) ?? "?"})`;
    case "project":
      return fieldString(f.name) ?? entity.id;
    case "story":
      return fieldString(f.summary) ?? entity.id;
    case "note":
      return `${fieldString(f.title) ?? entity.id} (${fieldString(f.date) ?? "undated"})`;
    case "question":
      return fieldString(f.question) ?? entity.id;
    case "situation":
      return "Current job-search situation";
    case "log":
      return `Log entry ${fieldString(f.date) ?? ""}`.trim();
    default:
      return entity.id;
  }
}

const WITH_BODY = new Set(["note", "story", "project", "situation", "log"]);

function refOf(entity: Entity): EntityRef {
  const ref: EntityRef = { id: entity.id, kind: entity.kind, label: labelOf(entity), file: entity.file };
  if (WITH_BODY.has(entity.kind) && entity.body.trim()) ref.body = entity.body;
  return ref;
}

function claimView(entity: Entity, bank: v2.BankV2, linkedFrom: string[]): ClaimView {
  const f = entity.fields;
  const view: ClaimView = {
    id: entity.id,
    type: fieldString(f.type) ?? "",
    statement: fieldString(f.statement) ?? "",
    wording: fieldListKeepEmpty(f.wording),
    approval: approvalOf(entity),
    visibility: fieldString(f.visibility) ?? "",
    tags: [...fieldListKeepEmpty(f.role_tags), ...fieldListKeepEmpty(f.topics)],
    links: linksOf(entity).map((link) => (bank.get(link.id) ? link : { ...link, missing: true })),
    evidence: fieldListKeepEmpty(f.evidence),
    sources: fieldListKeepEmpty(f.sources),
    linkedFrom,
    file: entity.file,
    revision: revisionOf(entity.text),
  };
  for (const key of ["level", "as_of", "review_after", "checked"] as const) {
    const value = fieldString(f[key]);
    if (value) view[key] = value;
  }
  return view;
}

/** Ids of entities linking to each id, from every link field. */
function reverseLinks(bank: v2.BankV2): Map<string, string[]> {
  const reverse = new Map<string, string[]>();
  for (const entity of bank.entities) {
    for (const { id } of linksOf(entity)) {
      const sources = reverse.get(id) ?? [];
      if (!sources.includes(entity.id)) sources.push(entity.id);
      reverse.set(id, sources);
    }
  }
  return reverse;
}

/** Every Claim with its links, and the entities they touch. */
export function listClaims(bankDir: string): ClaimsResponse {
  const bank = v2.readBankV2(bankDir);
  const reverse = reverseLinks(bank);
  const claims = bank.ofKind("claim").map((entity) => claimView(entity, bank, reverse.get(entity.id) ?? []));
  const entities: Record<string, EntityRef> = {};
  const add = (id: string) => {
    const entity = bank.get(id);
    if (entity && !entities[id]) entities[id] = refOf(entity);
  };
  for (const claim of claims) {
    add(claim.id);
    for (const link of claim.links) add(link.id);
    for (const id of claim.evidence) add(id);
    for (const id of claim.linkedFrom) add(id);
  }
  return { dir: bank.dir, claims, entities, issues: bank.issues.length };
}

/** Reads one Claim and checks the page saw its current text. */
function currentClaim(bankDir: string, id: string, revision: unknown): { bank: v2.BankV2; entity: Entity } {
  const bank = v2.readBankV2(bankDir);
  const entity = bank.get(id);
  if (!entity || entity.kind !== "claim") throw new BankError(`No Claim ${id} in the bank.`, 404);
  if (typeof revision !== "string" || revision !== revisionOf(entity.text)) {
    throw new BankError(`${id} changed on disk since this page read it. Reload and try again.`, 409);
  }
  return { bank, entity };
}

function viewAfterWrite(bankDir: string, id: string): ClaimView {
  const bank = v2.readBankV2(bankDir);
  const entity = bank.get(id)!;
  return claimView(entity, bank, reverseLinks(bank).get(id) ?? []);
}

const normalize = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * Sets a Claim's statement and wordings. The approval stamp stays as it was, so
 * the Claim shows as changed since approval until you approve it again.
 */
export function editClaim(bankDir: string, id: string, edit: Partial<ClaimEdit>): ClaimView {
  const { entity } = currentClaim(bankDir, id, edit.revision);
  if (typeof edit.statement !== "string" || !Array.isArray(edit.wording) || edit.wording.some((w) => typeof w !== "string")) {
    throw new BankError("An edit needs a statement and a list of wordings.");
  }
  const statement = normalize(edit.statement);
  if (!statement) throw new BankError("The statement can't be empty.");
  const wording = edit.wording.map(normalize).filter(Boolean);
  const repeated = wording.find((w, i) => wording.indexOf(w) !== i);
  if (repeated) throw new BankError(`The wording "${repeated}" is there twice.`);
  const fields: v2.Fields = { ...entity.fields, statement };
  if (wording.length) fields.wording = wording;
  else delete fields.wording;
  v2.writeEntity(bankDir, { id: entity.id, kind: entity.kind, fields, body: entity.body });
  return viewAfterWrite(bankDir, id);
}

/** Your approval of the Claim's current statement and wordings: writes the stamp, as `bank approve` does. */
export function approveClaim(bankDir: string, id: string, revision: unknown): ClaimView {
  currentClaim(bankDir, id, revision);
  const result = v2.approveClaims(bankDir, { ids: [id] });
  const refused = result.refused[0];
  if (refused) throw new BankError(`Can't approve ${id}: ${refused.reason}.`);
  return viewAfterWrite(bankDir, id);
}

/**
 * Deletes a Claim's file and takes its id out of every link field that names
 * it, so the bank still checks. Files outside the bank are not changed.
 */
export function deleteClaim(bankDir: string, id: string, revision: unknown): DeleteResult {
  const { bank, entity } = currentClaim(bankDir, id, revision);
  const updated: string[] = [];
  for (const other of bank.entities) {
    if (other.id === id) continue;
    let changed = false;
    const fields: v2.Fields = { ...other.fields };
    for (const field of LINK_FIELDS) {
      const value = fields[field];
      if (typeof value === "string" && value === id) {
        delete fields[field];
        changed = true;
      } else if (Array.isArray(value) && value.includes(id)) {
        fields[field] = value.filter((item) => item !== id);
        changed = true;
      }
    }
    if (changed) updated.push(v2.writeEntity(bankDir, { id: other.id, kind: other.kind, fields, body: other.body }));
  }
  rmSync(join(bank.dir, entity.file));
  return { deleted: id, updated };
}

const SKIP_DIRS = new Set([".git", "node_modules", ".venv"]);
const TEXT_FILE = /\.(md|json|toml|ya?ml|txt|csv)$/i;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Text files in the data folder, outside the bank, that mention the id. */
export function claimUsage(dataRoot: string, id: string): UsageResponse {
  const pattern = new RegExp(`(^|[^A-Z0-9-])${id.replace(/[-]/g, "\\-")}(?![A-Z0-9-])`);
  const files: string[] = [];
  const bankDir = dataFolder(dataRoot).bank;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && path !== bankDir) walk(path);
      } else if (entry.isFile() && TEXT_FILE.test(entry.name) && statSync(path).size <= MAX_FILE_BYTES) {
        if (pattern.test(readFileSync(path, "utf8"))) files.push(relative(dataRoot, path).split(sep).join("/"));
      }
    }
  };
  if (existsSync(dataRoot)) walk(dataRoot);
  return { id, files: files.sort() };
}
