import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EntityFile, Fields } from "./bank-v2/file.ts";
import type { BankV2, Claim } from "./bank-v2/read.ts";
import { writeEntity } from "./bank-v2/write.ts";
import { approvalHash } from "./bank-v2/wording.ts";
import { claimText, cvsDir, type CvDraft } from "./cv-draft.ts";
import { readVersions, versionsDir } from "./cv-version.ts";
import { applicationsFolder } from "./data-folder.ts";
import { fieldText } from "./fields.ts";

/**
 * Learn from sent CVs (roadmap 1.9), after Career Tracker's `cv_pipeline.py
 * learn` (IUR-75): when two sent CVs reword the same Claim the same way by
 * hand, propose that wording as the Claim's new first wording, so later CVs
 * start from it. You accept or decline each proposal; nothing in the bank
 * changes before you accept.
 *
 * Two sources of sent CVs:
 *   - Career Tracker's accepted CVs: the `[[edit]]` rows of kind `wording` in
 *     applications/<slug>/precedent.toml, grouped by their `archetype` as
 *     Career Tracker grouped them (same proposal ids, `L-` + 6 hex).
 *   - CVs marked sent in the CV app (cvs/versions/, roadmap 1.7): a line that
 *     cites one Claim and differs from that Claim's first wording is an edit.
 *     They have no archetype and group together as "cv-app".
 *
 * Career Tracker's other proposal kinds (headline, descriptor, lead, cut,
 * Skills label, Summary sentence) changed Positioning profiles, which 1.7
 * deleted; they are not proposed.
 *
 * Declines are kept where Career Tracker kept them,
 * applications/learn-decisions.toml. Accepting writes the wording first on the
 * Claim, cites a new note `UCN-<date>-learn-<hex>` and stamps the Claim
 * approved when its wordings were approved before: you approved the new one
 * by accepting it.
 */

export const CV_APP_GROUP = "cv-app";
const PRECEDENT_FILE = "precedent.toml";

export type WordingEdit = {
  /** The archetype (Career Tracker) or "cv-app". */
  group: string;
  /** applications/<slug> or the sent CV's id. */
  source: string;
  claim: string;
  value: string;
};

export type LearnProposal = {
  id: string;
  group: string;
  claim: string;
  /** The proposed first wording. */
  value: string;
  /** The Claim's first wording now. */
  current: string;
  /** Sent CVs that carry this wording. */
  sources: string[];
  /** One of several wordings sent CVs used for this Claim; each was used once. */
  option: boolean;
  /** Other groups whose sent CVs print the Claim: the change reaches their next CVs too. */
  alsoUsedBy: string[];
};

/** Career Tracker's learn `norm`: "&" as "and", one space, no final period, case-folded. */
export function learnNorm(text: string): string {
  return text
    .replace(/\s+&\s+/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .trim()
    .toLowerCase();
}

/** Career Tracker's `proposal_id` for a wording proposal. */
export function learnProposalId(group: string, claim: string, value: string): string {
  return `L-${createHash("sha1").update(`${group}|wording|${claim}|${learnNorm(value)}`).digest("hex").slice(0, 6)}`;
}

// ---------------------------------------------------------------- the TOML Career Tracker wrote

type TomlValue = string | number | boolean | string[];
type TomlTable = Record<string, TomlValue>;
export type TomlDoc = { root: TomlTable; tables: Record<string, TomlTable>; arrays: Record<string, TomlTable[]> };

function tomlString(raw: string): string {
  return JSON.parse(raw.replace(/\\U([0-9a-fA-F]{8})/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16))));
}

const STRING = /"(?:[^"\\]|\\.)*"/g;

function tomlValue(raw: string): TomlValue {
  const v = raw.trim();
  if (v.startsWith('"')) return tomlString(v.match(STRING)![0]!);
  if (v.startsWith("[")) return (v.match(STRING) ?? []).map(tomlString);
  if (v === "true" || v === "false") return v === "true";
  return Number(v);
}

/**
 * The TOML subset Career Tracker's precedent.toml and learn-decisions.toml use:
 * comments, `key = value` (strings, numbers, booleans, one-line string arrays),
 * `[table]` and `[[array-of-tables]]`.
 */
export function parseSimpleToml(text: string): TomlDoc {
  const doc: TomlDoc = { root: {}, tables: {}, arrays: {} };
  let current = doc.root;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const array = line.match(/^\[\[\s*([\w.-]+)\s*\]\]$/);
    const table = line.match(/^\[\s*([\w.-]+)\s*\]$/);
    if (array) {
      current = {};
      (doc.arrays[array[1]!] ??= []).push(current);
    } else if (table) current = doc.tables[table[1]!] ??= {};
    else {
      const m = line.match(/^("(?:[^"\\]|\\.)*"|[\w.-]+)\s*=\s*(.+)$/);
      if (m) current[m[1]!.startsWith('"') ? tomlString(m[1]!) : m[1]!] = tomlValue(m[2]!);
    }
  }
  return doc;
}


export type Precedent = { slug: string; archetype: string; claims: Set<string>; edits: WordingEdit[] };

/** Career Tracker's accepted CVs, by applications/<slug>, sorted by slug. */
export function readPrecedents(applicationsDir: string): Precedent[] {
  if (!existsSync(applicationsDir)) return [];
  const out: Precedent[] = [];
  for (const slug of readdirSync(applicationsDir).sort()) {
    const path = join(applicationsDir, slug, PRECEDENT_FILE);
    if (!existsSync(path)) continue;
    let doc: TomlDoc;
    try {
      doc = parseSimpleToml(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    const archetype = fieldText(doc.root.archetype);
    const order = doc.tables.order ?? {};
    const claims = new Set(Object.values(order).flatMap((v) => (Array.isArray(v) ? v : [])));
    const edits = (doc.arrays.edit ?? [])
      .filter((e) => e.kind === "wording")
      .map((e) => ({ group: archetype, source: slug, claim: fieldText(e.target), value: fieldText(e.value) }));
    out.push({ slug, archetype, claims, edits });
  }
  return out;
}

export function declinedIds(applicationsDir: string): Set<string> {
  const path = applicationsFolder(applicationsDir).learnDecisions;
  if (!existsSync(path)) return new Set();
  try {
    return new Set((parseSimpleToml(readFileSync(path, "utf8")).arrays.declined ?? []).map((row) => fieldText(row.id)));
  } catch {
    return new Set();
  }
}

// ---------------------------------------------------------------- CVs sent from the CV app

/** Summary, Skills and bullet lines that cite exactly one Claim: the first such line per Claim. */
function singleClaimLines(draft: CvDraft): Map<string, string> {
  const lines = [...draft.summary, ...draft.skills, ...draft.roles.flatMap((r) => r.bullets), ...(draft.projects ?? []).flatMap((p) => p.bullets)];
  const found = new Map<string, string>();
  for (const l of lines) if (l.claims.length === 1 && !found.has(l.claims[0]!)) found.set(l.claims[0]!, l.text);
  return found;
}

/** Wording edits in the CVs marked sent from the CV app: a single-Claim line that isn't the Claim's first wording. */
export function sentCvEdits(bank: BankV2, cvs: string = cvsDir()): { edits: WordingEdit[]; printed: Map<string, Set<string>> } {
  const dir = versionsDir(cvs);
  const edits: WordingEdit[] = [];
  const printed = new Map<string, Set<string>>();
  if (!existsSync(dir)) return { edits, printed };
  const cvIds = new Set(readdirSync(dir).map((f) => f.match(/^(CV-.+)-r\d+\.md$/)?.[1]).filter((x): x is string => !!x));
  for (const cv of [...cvIds].sort()) {
    // The latest sent revision of each CV speaks for it.
    const sent = readVersions(cv, cvs).find((v) => v.sent);
    if (!sent) continue;
    for (const [claimId, text] of singleClaimLines(sent.draft)) {
      (printed.get(claimId) ?? printed.set(claimId, new Set()).get(claimId)!).add(cv);
      const entity = bank.get(claimId);
      if (entity?.kind !== "claim") continue;
      const claim = bank.claims().find((c) => c.id === claimId)!;
      if (learnNorm(text) !== learnNorm(claimText(claim))) edits.push({ group: CV_APP_GROUP, source: cv, claim: claimId, value: text });
    }
  }
  return { edits, printed };
}

// ---------------------------------------------------------------- proposals

// A tenure figure stretched over other scope must not become a wording (IUR-80).
// Career Tracker parsed the scope; this keeps it simpler and stricter: a
// number of years only in a tenure Claim's own wording.
const YEARS = /\b\d+\+?\s*(?:years|yrs)\b/i;

function stretchesTenure(claim: string, value: string): boolean {
  return YEARS.test(value) && !claim.startsWith("CLM-TENURE-");
}

/**
 * Edits two or more sent CVs of one group share: the same Claim with the same
 * wording in two CVs is one proposal; the same Claim reworded differently in
 * two CVs gives one option per wording. Declined proposals, ones the bank
 * already reflects (the Claim's first wording) and Claims the bank no longer
 * has are left out.
 */
export function findProposals(options: { bank: BankV2; applicationsDir: string; cvsDir?: string }): LearnProposal[] {
  const { bank } = options;
  const precedents = readPrecedents(options.applicationsDir);
  const sent = sentCvEdits(bank, options.cvsDir);
  const edits = [...precedents.flatMap((p) => p.edits), ...sent.edits];

  // group|claim → norm(value) → [first edit, sources]
  const groups = new Map<string, Map<string, { edit: WordingEdit; sources: string[] }>>();
  const seen = new Set<string>();
  for (const e of edits) {
    if (!e.group) continue;
    const key = `${e.group}|${e.claim}`;
    const valueKey = learnNorm(e.value);
    if (seen.has(`${e.source}|${key}|${valueKey}`)) continue;
    seen.add(`${e.source}|${key}|${valueKey}`);
    const values = groups.get(key) ?? groups.set(key, new Map()).get(key)!;
    const entry = values.get(valueKey) ?? values.set(valueKey, { edit: e, sources: [] }).get(valueKey)!;
    entry.sources.push(e.source);
  }

  const declined = declinedIds(options.applicationsDir);
  const claims = new Map(bank.claims().map((c) => [c.id, c]));
  const usedBy = (claimId: string, group: string): string[] => {
    const by = new Map<string, string[]>();
    for (const p of precedents)
      if (p.archetype && p.archetype !== group && p.claims.has(claimId)) (by.get(p.archetype) ?? by.set(p.archetype, []).get(p.archetype)!).push(p.slug);
    if (group !== CV_APP_GROUP) {
      const cvs = sent.printed.get(claimId);
      if (cvs?.size) by.set(CV_APP_GROUP, [...cvs]);
    }
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([g, s]) => `${g} (${[...s].sort().join(", ")})`);
  };

  const out: LearnProposal[] = [];
  for (const [key, values] of groups) {
    const all = new Set([...values.values()].flatMap((v) => v.sources));
    if (all.size < 2) continue;
    const shared = [...values.values()].filter((v) => v.sources.length >= 2);
    const chosen = shared.length ? shared : [...values.values()];
    const [group, claimId] = key.split("|") as [string, string];
    const claim: Claim | undefined = claims.get(claimId);
    for (const { edit, sources } of chosen) {
      const id = learnProposalId(group, claimId, edit.value);
      if (!claim || declined.has(id)) continue;
      const current = claim.wording?.[0] ?? "";
      if (learnNorm(current) === learnNorm(edit.value) || stretchesTenure(claimId, edit.value)) continue;
      out.push({
        id,
        group,
        claim: claimId,
        value: edit.value,
        current: claimText(claim),
        sources: [...sources].sort(),
        option: !shared.length && values.size > 1,
        alsoUsedBy: usedBy(claimId, group),
      });
    }
  }
  return out.sort((a, b) => a.group.localeCompare(b.group) || a.claim.localeCompare(b.claim) || a.value.localeCompare(b.value));
}

// ---------------------------------------------------------------- accept and decline

const tomlQuote = (s: string) => JSON.stringify(s);

export function proposalSummary(p: Pick<LearnProposal, "claim" | "value">): string {
  return `${p.claim}: approved wording '${p.value}'`;
}

export function declineProposal(p: LearnProposal, applicationsDir: string, today: string): void {
  const path = applicationsFolder(applicationsDir).learnDecisions;
  const head = existsSync(path) ? "" : "# Learn proposals the user declined (IUR-75). `learn` skips these ids.\n";
  appendFileSync(path, `${head}\n[[declined]]\nid = ${tomlQuote(p.id)}\ndate = ${tomlQuote(today)}\nproposal = ${tomlQuote(proposalSummary(p))}\n`);
}

/**
 * Writes an accepted proposal into the bank: the wording first on the Claim
 * (moved there if the Claim already has it), a note recording the decision
 * in the Claim's evidence, today as `checked`. The approval stamp is renewed
 * only when it was current before, so other unapproved changes still wait
 * for you. Returns the note id.
 */
export function acceptProposal(p: LearnProposal, bank: BankV2, today: string): { note: string; approved: boolean } {
  const entity = bank.get(p.claim);
  if (!entity || entity.kind !== "claim") throw new Error(`No Claim ${p.claim} in the bank.`);
  const claim = bank.claims().find((c) => c.id === p.claim)!;
  const note = `UCN-${today}-learn-${p.id.slice(2).toLowerCase()}`;
  if (bank.get(note)) throw new Error(`${p.id} was already accepted (${note}).`);
  const wordings = claim.wording ?? [];
  const wasApproved = !!claim.approved && claim.approved === approvalHash(claim.statement, wordings);
  const next = [p.value, ...wordings.filter((w) => learnNorm(w) !== learnNorm(p.value))];
  const evidence = Array.isArray(entity.fields.evidence) ? entity.fields.evidence : [];
  const fields: Fields = { ...entity.fields, wording: next, evidence: [...evidence, note], checked: today };
  if (wasApproved) fields.approved = approvalHash(claim.statement, next);
  else delete fields.approved;
  const noteEntity: EntityFile = {
    id: note,
    kind: "note",
    fields: { date: today, title: "Learned from sent CVs", source: "cv" },
    body: `User approved ${today} (CV app, Learn, ${p.id}): ${proposalSummary(p)}. Same edit in the sent CVs for ${p.sources.join(", ")}. Bank change: ${p.claim} wording (first) '${p.value}'; evidence ${note}.`,
  };
  writeEntity(bank.dir, noteEntity);
  writeEntity(bank.dir, { id: entity.id, kind: entity.kind, fields, body: entity.body });
  return { note, approved: wasApproved };
}
