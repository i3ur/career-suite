import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { EntityFileError, parseEntityFile, splitFrontmatter, type EntityFile, type Fields, type Value } from "./file.ts";
import { parseDocument } from "yaml";
import {
  BANK_FILE,
  DEFAULT_STALE_AFTER_MONTHS,
  KIND_INFO,
  KINDS,
  SUPPORTED_FORMATS,
  type Kind,
} from "./kinds.ts";

/** An entity as read from disk. */
export interface Entity extends EntityFile {
  /** Path relative to the bank root, `/`-separated. */
  file: string;
  /** Raw file text, for the canonical-form check. */
  text: string;
}

export interface ReadIssue {
  file: string;
  message: string;
}

export interface BankSettings {
  format: string;
  staleAfterMonths: number;
  fields: Fields;
}

export class BankFormatError extends Error {}

const str = (value: Value | undefined): string | undefined => (typeof value === "string" ? value : undefined);
const list = (value: Value | undefined): string[] => (Array.isArray(value) ? value : typeof value === "string" ? [value] : []);

/** Typed views. Each keeps its entity for the fields not listed. */
export interface Claim {
  id: string;
  entity: Entity;
  type: string;
  statement: string;
  wording: string[];
  level?: string;
  visibility: string;
  roleTags: string[];
  links: string[];
  evidence: string[];
  asOf?: string;
  reviewAfter?: string;
  checked?: string;
}

export function toClaim(entity: Entity): Claim {
  const f = entity.fields;
  return {
    id: entity.id,
    entity,
    type: str(f.type) ?? "",
    statement: str(f.statement) ?? "",
    wording: list(f.wording),
    level: str(f.level),
    visibility: str(f.visibility) ?? "",
    roleTags: list(f.role_tags),
    links: list(f.links),
    evidence: list(f.evidence),
    asOf: str(f.as_of),
    reviewAfter: str(f.review_after),
    checked: str(f.checked),
  };
}

export interface Role {
  id: string;
  entity: Entity;
  employer: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  cvNote?: string;
}

export function toRole(entity: Entity): Role {
  const f = entity.fields;
  return {
    id: entity.id,
    entity,
    employer: str(f.employer) ?? "",
    title: str(f.title) ?? "",
    start: str(f.start) ?? "",
    end: str(f.end) ?? "",
    location: str(f.location),
    cvNote: str(f.cv_note),
  };
}

/** Bank v2, read whole. Reading never fails on content; problems are listed in `issues`. */
export class BankV2 {
  readonly #byId = new Map<string, Entity>();
  #reverse?: Map<string, string[]>;

  constructor(
    /** Absolute path of the bank folder. */
    readonly dir: string,
    readonly settings: BankSettings | undefined,
    /** Every entity, sorted by file path. Ids may repeat; `get` returns the first. */
    readonly entities: Entity[],
    readonly issues: ReadIssue[],
  ) {
    for (const entity of entities) if (!this.#byId.has(entity.id)) this.#byId.set(entity.id, entity);
  }

  get(id: string): Entity | undefined {
    return this.#byId.get(id);
  }

  ofKind(kind: Kind): Entity[] {
    return this.entities.filter((entity) => entity.kind === kind);
  }

  claims(): Claim[] {
    return this.ofKind("claim").map(toClaim);
  }

  roles(): Role[] {
    return this.ofKind("role").map(toRole);
  }

  /**
   * Claims a CV, letter or gap match may use: every Claim in claims/ is
   * confirmed, so only visibility and an optional role tag filter. The one
   * eligibility query every app uses.
   */
  eligibleClaims(options: { visibility?: string; roleTag?: string } = {}): Claim[] {
    const visibility = options.visibility ?? "public_cv";
    return this.claims().filter(
      (claim) => claim.visibility === visibility && (!options.roleTag || claim.roleTags.includes(options.roleTag)),
    );
  }

  /** Ids this entity links to (its `links`, plus `role` and `stack` on a Project). */
  linksFrom(id: string): string[] {
    const entity = this.get(id);
    if (!entity) return [];
    const out = [...list(entity.fields.links), ...list(entity.fields.role), ...list(entity.fields.stack)];
    return [...new Set(out)];
  }

  /** Ids of entities that link to this id: links are written one way, the reverse is computed. */
  linksTo(id: string): string[] {
    if (!this.#reverse) {
      this.#reverse = new Map();
      for (const entity of this.entities) {
        for (const target of this.linksFrom(entity.id)) {
          const sources = this.#reverse.get(target) ?? [];
          if (!sources.includes(entity.id)) sources.push(entity.id);
          this.#reverse.set(target, sources);
        }
      }
    }
    return this.#reverse.get(id) ?? [];
  }

  counts(): Record<Kind, number> {
    const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<Kind, number>;
    for (const entity of this.entities) if ((KINDS as readonly string[]).includes(entity.kind)) counts[entity.kind as Kind]++;
    return counts;
  }
}

function markdownFiles(root: string, folder: string): string[] {
  const dir = join(root, folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => `${folder}/${entry.name}`)
    .sort();
}

/** Reads bank.md: its frontmatter holds the format version and settings. */
export function readSettings(dir: string): { settings?: BankSettings; issue?: string } {
  const path = join(dir, BANK_FILE);
  if (!existsSync(path)) return { issue: `${BANK_FILE} is missing` };
  try {
    const { yaml } = splitFrontmatter(readFileSync(path, "utf8"));
    const doc = parseDocument(yaml, { schema: "failsafe" });
    const fields = (doc.toJS() ?? {}) as Fields;
    const format = str(fields.format);
    if (!format) return { issue: `${BANK_FILE} has no format` };
    const months = Number(str(fields.stale_after_months) ?? DEFAULT_STALE_AFTER_MONTHS);
    return { settings: { format, staleAfterMonths: months, fields } };
  } catch (error) {
    return { issue: `${BANK_FILE}: ${(error as Error).message}` };
  }
}

/**
 * Reads a Bank v2 folder: the entity folders and review/questions. Files in
 * other places (sources/, notes from apps' to-bank/ folders) are not entities.
 * Throws BankFormatError when bank.md names a format this code does not support,
 * unless `allowAnyFormat` is set (the checker reports it instead).
 */
export function readBankV2(bankDir: string, options: { allowAnyFormat?: boolean } = {}): BankV2 {
  const dir = resolve(bankDir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new BankFormatError(`bank folder not found: ${dir}`);
  const issues: ReadIssue[] = [];
  const { settings, issue } = readSettings(dir);
  if (issue) issues.push({ file: BANK_FILE, message: issue });
  if (settings && !SUPPORTED_FORMATS.includes(settings.format) && !options.allowAnyFormat) {
    throw new BankFormatError(`unsupported bank format ${settings.format}; this code reads ${SUPPORTED_FORMATS.join(", ")}`);
  }
  const files = [...new Set(KINDS.map((kind) => KIND_INFO[kind].folder))].flatMap((folder) => markdownFiles(dir, folder));
  const entities: Entity[] = [];
  for (const file of files.sort()) {
    const text = readFileSync(join(dir, file), "utf8");
    try {
      entities.push({ ...parseEntityFile(text), file, text });
    } catch (error) {
      if (!(error instanceof EntityFileError)) throw error;
      issues.push({ file, message: error.message });
    }
  }
  return new BankV2(dir, settings, entities, issues);
}
