import { existsSync } from "node:fs";
import { join } from "node:path";
import { serializeEntity } from "./file.ts";
import {
  CORE_ROLE_TAGS,
  KIND_INFO,
  KINDS,
  PRINTED_VISIBILITIES,
  SUPPORTED_FORMATS,
  kindOfId,
  type Kind,
} from "./kinds.ts";
import { readBankV2, toClaim, type BankV2, type Entity } from "./read.ts";
import { validate } from "./schema.ts";
import { approvalHash } from "./wording.ts";

export type Level = "error" | "warning";

export interface CheckIssue {
  level: Level;
  /** Stable code, for filtering and for --strict. */
  code: string;
  file: string;
  id?: string;
  message: string;
}

export interface CheckOptions {
  /** The day to compare review_after and checked dates with; defaults to today. */
  today?: string;
  /** Treat a missing or unapproved wording as an error (the career-data pre-commit hook uses this). */
  strict?: boolean;
}

/** Codes that --strict turns into errors. */
export const STRICT_CODES = ["wording-missing", "wording-changed"] as const;

const asList = (value: unknown): string[] => (Array.isArray(value) ? value : typeof value === "string" ? [value] : []);

function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Checks a Bank v2 folder: the schema of every entity, then what a schema
 * can't see — filename = id, the right folder for the kind, unique ids, links
 * that resolve, cited notes and source files that exist, the format version —
 * and, as warnings, missing wordings on printed Claims, wordings not approved
 * since their last change, files not in canonical form, and facts due for review.
 */
export function checkBank(bankDir: string, options: CheckOptions = {}): { bank: BankV2; issues: CheckIssue[] } {
  const bank = readBankV2(bankDir, { allowAnyFormat: true });
  const issues: CheckIssue[] = [];
  const add = (level: Level, code: string, file: string, message: string, id?: string) =>
    issues.push({ level, code, file, message, ...(id ? { id } : {}) });
  const today = options.today ?? new Date().toISOString().slice(0, 10);

  for (const issue of bank.issues) add("error", issue.file === "bank.md" ? "format" : "parse", issue.file, issue.message);
  if (bank.settings) {
    if (!SUPPORTED_FORMATS.includes(bank.settings.format)) {
      add("error", "format", "bank.md", `format ${bank.settings.format} is not supported (${SUPPORTED_FORMATS.join(", ")})`);
    }
    for (const message of validate("bank", bank.settings.fields)) add("error", "schema", "bank.md", message);
  }
  const staleAfter = bank.settings?.staleAfterMonths ?? 12;

  const seen = new Map<string, string>();
  for (const entity of bank.entities) {
    const { id, kind, file } = entity;
    const at = (level: Level, code: string, message: string) => add(level, code, file, message, id);

    if (!(KINDS as readonly string[]).includes(kind)) {
      at("error", "schema", `unknown kind ${kind}`);
      continue;
    }
    const info = KIND_INFO[kind as Kind];
    for (const message of validate(kind, { id, kind, ...entity.fields })) at("error", "schema", message);
    if (file !== `${info.folder}/${id}.md`) {
      at("error", "location", `a ${kind} with id ${id} belongs at ${info.folder}/${id}.md`);
    }
    const first = seen.get(id);
    if (first) at("error", "duplicate-id", `id also used by ${first}`);
    else seen.set(id, file);
    if (!info.hasBody && entity.body) at("error", "body", `a ${kind} has no body; move the text into a field or drop it`);
    if (entity.text !== serializeEntity(entity)) at("warning", "not-canonical", "not in canonical form; `bank fmt` rewrites it");

    for (const target of [...asList(entity.fields.links), ...asList(entity.fields.role), ...asList(entity.fields.stack)]) {
      if (target === id) at("error", "link", "links to itself");
      else if (!bank.get(target)) at("error", "link", `links to ${target}, which does not exist`);
    }
    if (kind === "project") {
      const role = entity.fields.role;
      if (typeof role === "string" && bank.get(role) && kindOfId(role) !== "role") at("error", "link", `role ${role} is not a Role`);
      for (const skill of asList(entity.fields.stack)) {
        const target = bank.get(skill);
        if (target && !(target.kind === "claim" && target.fields.type === "skill")) at("error", "link", `stack ${skill} is not a skill Claim`);
      }
    }
    for (const cited of asList(entity.fields.evidence)) {
      if (cited.startsWith("UCN-") && bank.get(cited)?.kind !== "note") at("error", "evidence", `cites note ${cited}, which does not exist`);
    }
    if (kind === "note" && typeof entity.fields.supersedes === "string" && bank.get(entity.fields.supersedes)?.kind !== "note") {
      at("error", "evidence", `supersedes ${entity.fields.supersedes}, which does not exist`);
    }
    for (const source of asList(entity.fields.sources)) {
      if (!existsSync(join(bank.dir, source))) at("error", "source", `source file ${source} does not exist`);
    }

    const reviewAfter = entity.fields.review_after;
    if (typeof reviewAfter === "string" && reviewAfter < today) at("warning", "review-due", `review_after ${reviewAfter} has passed`);
    const checked = entity.fields.checked;
    if (typeof checked === "string" && /^\d{4}-\d{2}-\d{2}$/.test(checked) && addMonths(checked, staleAfter) < today) {
      at("warning", "stale", `last checked ${checked}, more than ${staleAfter} months ago`);
    }

    if (kind === "claim") checkClaim(entity, at);
  }

  if (options.strict) {
    for (const issue of issues) if ((STRICT_CODES as readonly string[]).includes(issue.code)) issue.level = "error";
  }
  return { bank, issues };
}

function checkClaim(entity: Entity, at: (level: Level, code: string, message: string) => void): void {
  const claim = toClaim(entity);
  const roleTags = Array.isArray(claim.role_tags) ? claim.role_tags : [];
  const wordings = Array.isArray(claim.wording) ? claim.wording : [];
  if (roleTags.length > 0 && !roleTags.some((tag) => (CORE_ROLE_TAGS as readonly string[]).includes(tag))) {
    at("error", "role-tags", `role_tags needs one core tag: ${CORE_ROLE_TAGS.join(", ")}`);
  }
  if (claim.level && claim.type !== "skill") at("error", "level", "only skill Claims have a level");
  if ((PRINTED_VISIBILITIES as readonly string[]).includes(claim.visibility) && wordings.length === 0) {
    at("warning", "wording-missing", `a ${claim.visibility} Claim needs at least one wording`);
  }
  if (wordings.length > 0) {
    const stamp = approvalHash(claim.statement ?? "", wordings);
    if (!claim.approved) at("warning", "wording-changed", "wordings are not approved; run the bank-wording skill");
    else if (claim.approved !== stamp) at("warning", "wording-changed", "statement or wordings changed since approval; run the bank-wording skill");
  }
}

/** Counts per level, for a summary line. */
export function summarize(issues: CheckIssue[]): { errors: number; warnings: number; byCode: Record<string, number> } {
  const byCode: Record<string, number> = {};
  for (const issue of issues) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
  return {
    errors: issues.filter((issue) => issue.level === "error").length,
    warnings: issues.filter((issue) => issue.level === "warning").length,
    byCode,
  };
}
