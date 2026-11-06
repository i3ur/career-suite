import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { ELIGIBLE_STATUSES, NOTES_PATH, RECORD_KINDS, type RecordKind } from "./kinds.ts";
import {
  toBacklogItem,
  toClaim,
  toGuardrail,
  toPositioning,
  toRole,
  toSituation,
  toStory,
  type BacklogItem,
  type Claim,
  type Guardrail,
  type Positioning,
  type Role,
  type Situation,
  type Story,
} from "./model.ts";
import { commaTokens, parseNotes, parseRecords, type BankRecord, type Note, type ParseIssue } from "./parse.ts";

/** Compares two strings by code point, like Python's str ordering. */
function byCodePoint(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

function byParts(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d = byCodePoint(a[i]!, b[i]!);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/**
 * The record files of a bank: every *.md under it, except anything inside an
 * `archive` folder (where the notes live), sorted as Python sorts paths.
 */
export function recordFiles(bankDir: string): string[] {
  const found: string[][] = [];
  const walk = (parts: string[]) => {
    for (const entry of readdirSync(join(bankDir, ...parts), { withFileTypes: true })) {
      const next = [...parts, entry.name];
      const isDir = entry.isDirectory() || (entry.isSymbolicLink() && statSync(join(bankDir, ...next)).isDirectory());
      if (isDir) {
        if (entry.name !== "archive") walk(next);
      } else if (entry.name.endsWith(".md")) {
        found.push(next);
      }
    }
  };
  walk([]);
  return found.sort(byParts).map((parts) => parts.join("/"));
}

export interface BankCounts {
  files: number;
  records: number;
  notes: number;
  byKind: Record<RecordKind, number>;
}

/** Today's bank, read whole. Reading never fails on content; problems are listed in `issues`. */
export class Bank {
  readonly #byId = new Map<string, BankRecord>();
  readonly #notesById = new Map<string, Note>();
  #reverse?: Map<string, string[]>;

  constructor(
    /** Absolute path of the bank folder. */
    readonly dir: string,
    /** Record files, relative to `dir`. */
    readonly files: string[],
    /** Every record, in file order. Ids may repeat; `get` returns the first. */
    readonly records: BankRecord[],
    readonly notes: Note[],
    readonly issues: ParseIssue[],
  ) {
    for (const record of records) if (!this.#byId.has(record.id)) this.#byId.set(record.id, record);
    for (const note of notes) if (!this.#notesById.has(note.id)) this.#notesById.set(note.id, note);
  }

  get(id: string): BankRecord | undefined {
    return this.#byId.get(id);
  }

  note(id: string): Note | undefined {
    return this.#notesById.get(id);
  }

  ofKind(kind: RecordKind): BankRecord[] {
    return this.records.filter((record) => record.kind === kind);
  }

  claims(): Claim[] {
    return this.ofKind("Claim").map(toClaim);
  }

  roles(): Role[] {
    return this.ofKind("Role").map(toRole);
  }

  stories(): Story[] {
    return this.ofKind("Story").map(toStory);
  }

  guardrails(): Guardrail[] {
    return this.ofKind("Guardrail").map(toGuardrail);
  }

  positionings(): Positioning[] {
    return this.ofKind("Positioning").map(toPositioning);
  }

  backlog(): BacklogItem[] {
    return this.ofKind("Backlog").map(toBacklogItem);
  }

  situation(): Situation | undefined {
    const record = this.ofKind("Situation")[0];
    return record && toSituation(record);
  }

  /**
   * Claims a CV, letter or gap match may use: status user-confirmed or imported,
   * and the given visibility. The one eligibility query every app uses.
   */
  eligibleClaims(options: { visibility?: string; roleTag?: string } = {}): Claim[] {
    const visibility = options.visibility ?? "public_cv";
    return this.claims().filter(
      (claim) =>
        (ELIGIBLE_STATUSES as readonly string[]).includes(claim.status) &&
        claim.visibility === visibility &&
        (!options.roleTag || claim.roleTags.includes(options.roleTag)),
    );
  }

  /** Ids this record's `links` field names. */
  linksFrom(id: string): string[] {
    const record = this.get(id);
    return record ? commaTokens(record, "links") : [];
  }

  /** Ids of records whose `links` name this id. */
  linksTo(id: string): string[] {
    if (!this.#reverse) {
      this.#reverse = new Map();
      for (const record of this.records) {
        for (const target of commaTokens(record, "links")) {
          const sources = this.#reverse.get(target) ?? [];
          if (!sources.includes(record.id)) sources.push(record.id);
          this.#reverse.set(target, sources);
        }
      }
    }
    return this.#reverse.get(id) ?? [];
  }

  counts(): BankCounts {
    const byKind = Object.fromEntries(RECORD_KINDS.map((kind) => [kind, 0])) as Record<RecordKind, number>;
    for (const record of this.records) byKind[record.kind]++;
    return { files: this.files.length, records: this.records.length, notes: this.notes.length, byKind };
  }
}

export class BankNotFoundError extends Error {}

/** Reads a bank folder in today's format (Career Tracker's bank/). */
export function readBank(bankDir: string): Bank {
  const dir = resolve(bankDir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new BankNotFoundError(`bank folder not found: ${dir}`);
  const files = recordFiles(dir);
  const records = files.flatMap((file) => parseRecords(readFileSync(join(dir, file), "utf8"), file));
  const notesFile = join(dir, NOTES_PATH);
  const { notes, issues } = existsSync(notesFile)
    ? parseNotes(readFileSync(notesFile, "utf8"), NOTES_PATH)
    : { notes: [], issues: [] };
  return new Bank(dir, files, records, notes, issues);
}
