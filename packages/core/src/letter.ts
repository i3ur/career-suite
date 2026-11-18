import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields, type Value } from "./bank-v2/file.ts";
import type { BankV2, Claim } from "./bank-v2/read.ts";
import { cite, cvEligible, parseLine, str, targetSlug, type DraftLine } from "./cv-draft.ts";
import type { ExportFormat } from "./cv-export.ts";
import { claimNumbers, numbersIn, type JudgeFinding, type ReviewFinding } from "./cv-review.ts";
import { resolveDataRoot } from "./data-root.ts";

/**
 * Cover letters and motivations (roadmap 1.8). A letter is for one saved job.
 * It is built from two sources: your motivation for that job, in your own
 * words, and the Claims the job's fit allows, as on its CV. The motivation is
 * saved with the job in this app, not in the bank ("CV and Letters: user
 * experience", Letter motivation); past motivations are listed to reuse from.
 *
 *   motivations/MOT-<job>.md   kind motivation: job, company, created, edited.
 *                              Body: why you want this job, in your words.
 *   letters/LETTER-<job>.md    kind letter: job, fit, motivation (the
 *                              motivation's edited date it was drafted from),
 *                              relocation, revision, created, edited.
 *                              Body: the header lines (name, location, contact),
 *                              a blank line, then one paragraph per line; each
 *                              ends with what it cites, `text <!-- MOT-X CLM-A -->`.
 *   letters/REVIEW-<job>.md    its latest review (kind letter-review, the CV review's shape)
 *   letters/LETTER-<job>.docx, .pdf, letters/EXPORT-<job>.md   its latest export
 *   letters/versions/LETTER-<job>-r<n>.md (.docx, .pdf)       approved and sent revisions
 *
 * The greeting, the sign-off and a polite closing sentence carry no fact and
 * cite nothing; Career Tracker's letter review let the same lines through.
 */

export type Motivation = {
  id: string;
  job: string;
  company: string;
  created: string;
  edited: string;
  text: string;
};

export type LetterDraft = {
  id: string;
  job: string;
  /** Date of the fit check it was drafted from. */
  fit: string;
  /** The motivation's `edited` date it was drafted from. */
  motivation: string;
  relocation: boolean;
  revision: number;
  created: string;
  edited: string;
  /** Name first, then location, citizenship, relocation and contact. */
  header: DraftLine[];
  /** Greeting, paragraphs, sign-off and name, one per line. */
  body: DraftLine[];
};

// ---------------------------------------------------------------- paths and ids

export function lettersDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "letters");
}

export function motivationsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "motivations");
}

export function letterId(job: string): string {
  return `LETTER-${targetSlug(job)}`;
}

export function motivationId(job: string): string {
  return `MOT-${targetSlug(job)}`;
}

export function letterVersionId(letter: string, revision: number): string {
  return `${letter}-r${revision}`;
}

export function letterVersionsDir(dir: string = lettersDir()): string {
  return join(dir, "versions");
}

export function letterVersionFile(letter: string, revision: number, format: ExportFormat, dir: string = lettersDir()): string {
  return join(letterVersionsDir(dir), `${letterVersionId(letter, revision)}.${format}`);
}

// ---------------------------------------------------------------- courtesy lines

const GREETING = /^(?:Dear|Hello) [A-Z][\w&.'’ -]{0,60},$/;
const CLOSING = /^(?:(?:Best|Kind|Warm) regards|(?:Yours )?[Ss]incerely|Thank you),$/;
// A closing sentence that states no fact: "I've attached my CV and would welcome a conversation."
const POLITE = /\b(?:attached my (?:CV|resume|résumé)|welcome (?:a|the) (?:conversation|chance|call)|look forward to|hearing from you|thank you for (?:your )?(?:time|consideration))\b/i;

export function isClosing(text: string): boolean {
  return CLOSING.test(text);
}

/**
 * A line that carries no fact, so it needs no source: the greeting, the
 * sign-off, your name under it, or one short polite sentence with no number
 * and no name but the CV.
 */
export function courtesyLine(text: string, name: string): boolean {
  if (GREETING.test(text) || CLOSING.test(text) || (name && text === name)) return true;
  const t = text.replace(/’/g, "'");
  if (t.length > 200 || !POLITE.test(t) || /\d/.test(t)) return false;
  const words = t.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  return !words.slice(1).some((w) => /^[A-Z]/.test(w) && !["I", "I'd", "I've", "I'm", "CV"].includes(w));
}

// ---------------------------------------------------------------- the code check

export type LetterLine = { at: string; text: string; claims: string[] };

/** `header.0` …, `body.0` … */
export function letterLines(letter: LetterDraft): LetterLine[] {
  return [
    ...letter.header.map((l, i) => ({ at: `header.${i}`, text: l.text, claims: l.claims })),
    ...letter.body.map((l, i) => ({ at: `body.${i}`, text: l.text, claims: l.claims })),
  ];
}

/** The name the letter is signed with: the header's first line. */
export function letterName(letter: Pick<LetterDraft, "header">): string {
  return letter.header[0]?.text ?? "";
}

/**
 * The letter's code check: the same exact rules as a CV's, plus the
 * motivation as a source. Every finding blocks.
 *
 *   - every line cites a source, except courtesy lines (body only)
 *   - a cited MOT-… is this job's motivation
 *   - every cited CLM-… exists, is a Claim, may print (public_cv; identity and
 *     contact may be application_only) and is one the job's fit allows
 *   - every number appears in a cited Claim or the cited motivation
 */
export function letterCodeCheck(letter: LetterDraft, bank: BankV2, allowed: Set<string>, motivation?: Motivation): ReviewFinding[] {
  const eligible = cvEligible(bank);
  const ownMot = motivationId(letter.job);
  const name = letterName(letter);
  const findings: ReviewFinding[] = [];
  for (const l of letterLines(letter)) {
    const add = (f: Omit<ReviewFinding, "at">) => findings.push({ at: l.at, ...f });
    if (!l.claims.length) {
      if (!(l.at.startsWith("body.") && courtesyLine(l.text, name))) add({ code: "no-claim", message: "This line cites nothing: your motivation or a Claim." });
      continue;
    }
    const mots = l.claims.filter((id) => id.startsWith("MOT-"));
    const wrongMot = mots.filter((id) => id !== ownMot || !motivation);
    if (wrongMot.length)
      add({ code: "unknown-id", claims: wrongMot, message: `Not this job's motivation: ${wrongMot.join(", ")}. A letter may cite only ${ownMot}.` });
    const ids = l.claims.filter((id) => !id.startsWith("MOT-"));
    const unknown = ids.filter((id) => !bank.get(id));
    if (unknown.length) add({ code: "unknown-id", claims: unknown, message: `No such id in the bank: ${unknown.join(", ")}.` });
    const notClaim = ids.filter((id) => bank.get(id) && bank.get(id)!.kind !== "claim");
    if (notClaim.length) add({ code: "not-claim", claims: notClaim, message: `Not a Claim: ${notClaim.join(", ")}.` });
    const isClaim = ids.filter((id) => bank.get(id)?.kind === "claim");
    const hidden = isClaim.filter((id) => !eligible.has(id));
    if (hidden.length)
      add({ code: "not-public", claims: hidden, message: `Not a Claim a letter may print (public_cv, or identity and contact): ${hidden.join(", ")}.` });
    const outside = isClaim.filter((id) => eligible.has(id) && !allowed.has(id));
    if (outside.length) add({ code: "not-in-fit", claims: outside, message: `Outside this job's fit: ${outside.join(", ")}.` });
    const cited = isClaim.map((id) => eligible.get(id)).filter((c): c is Claim => !!c);
    const backed = new Set(cited.flatMap((c) => [...claimNumbers(c)]));
    if (motivation && mots.includes(ownMot)) for (const n of numbersIn(motivation.text)) backed.add(n);
    const loose = numbersIn(l.text).filter((n) => !backed.has(n));
    if (loose.length) add({ code: "number", message: `No cited source states ${loose.map((n) => `"${n}"`).join(", ")}.` });
  }
  return findings;
}

/** Every Claim id a letter cites (motivations left out). */
export function letterClaims(letter: LetterDraft): string[] {
  return [...new Set([...letter.header, ...letter.body].flatMap((l) => l.claims).filter((id) => !id.startsWith("MOT-")))];
}

// ---------------------------------------------------------------- Markdown

export function letterToMarkdown(letter: Pick<LetterDraft, "header" | "body">): string {
  const [name, ...rest] = letter.header;
  const out: string[] = [];
  if (name) out.push(`# ${cite(name)}`);
  out.push(...rest.map((l) => cite(l)));
  for (const l of letter.body) out.push("", cite(l));
  return out.join("\n");
}

export function markdownToLetter(body: string): Pick<LetterDraft, "header" | "body"> {
  const header: DraftLine[] = [];
  const lines: DraftLine[] = [];
  let inHeader = true;
  for (const raw of body.split("\n")) {
    const text = raw.trim();
    if (!text) {
      if (header.length) inHeader = false;
      continue;
    }
    if (inHeader) header.push(parseLine(text.replace(/^# /, "")));
    else lines.push(parseLine(text));
  }
  return { header, body: lines };
}

const LETTER_ORDER = ["job", "fit", "motivation", "relocation", "revision", "created", "edited"] as const;

export function letterToEntity(letter: LetterDraft): EntityFile {
  const fields: Fields = {
    job: letter.job,
    fit: letter.fit,
    motivation: letter.motivation,
    relocation: String(letter.relocation),
    revision: String(letter.revision),
    created: letter.created,
    edited: letter.edited,
  };
  return { id: letter.id, kind: "letter", fields, body: letterToMarkdown(letter) };
}

export function entityToLetter(entity: EntityFile): LetterDraft {
  const f = entity.fields;
  return {
    id: entity.id,
    job: str(f, "job"),
    fit: str(f, "fit"),
    motivation: str(f, "motivation"),
    relocation: str(f, "relocation") === "true",
    revision: Number(str(f, "revision")) || 1,
    created: str(f, "created"),
    edited: str(f, "edited"),
    ...markdownToLetter(entity.body),
  };
}

export function readLetter(job: string, dir: string = lettersDir()): LetterDraft | undefined {
  const path = join(dir, `${letterId(job)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "letter" ? entityToLetter(entity) : undefined;
}

export function writeLetter(letter: LetterDraft, dir: string = lettersDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${letter.id}.md`);
  writeFileSync(path, serializeEntity(letterToEntity(letter), { fieldOrder: LETTER_ORDER }));
  return path;
}

/** What the renderer reads: the letter without its citations. */
export function letterRenderInput(letter: LetterDraft): string {
  const plain = { header: letter.header.map((l) => ({ text: l.text, claims: [] })), body: letter.body.map((l) => ({ text: l.text, claims: [] })) };
  return `---\nid: ${letter.id}\nrevision: ${letter.revision}\n---\n\n${letterToMarkdown(plain)}\n`;
}

// ---------------------------------------------------------------- motivations

const MOT_ORDER = ["job", "company", "created", "edited"] as const;

export function motivationToEntity(m: Motivation): EntityFile {
  const fields: Fields = { job: m.job };
  if (m.company) fields.company = m.company;
  Object.assign(fields, { created: m.created, edited: m.edited });
  return { id: m.id, kind: "motivation", fields, body: m.text.trim() };
}

export function entityToMotivation(e: EntityFile): Motivation {
  const f = e.fields;
  return { id: e.id, job: str(f, "job"), company: str(f, "company"), created: str(f, "created"), edited: str(f, "edited"), text: e.body.trim() };
}

export function readMotivation(job: string, dir: string = motivationsDir()): Motivation | undefined {
  const path = join(dir, `${motivationId(job)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "motivation" ? entityToMotivation(entity) : undefined;
}

/** Every saved motivation, most recently edited first. */
export function readMotivations(dir: string = motivationsDir()): Motivation[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^MOT-.+\.md$/.test(f))
    .map((f) => parseEntityFile(readFileSync(join(dir, f), "utf8")))
    .filter((e) => e.kind === "motivation")
    .map(entityToMotivation)
    .sort((a, b) => b.edited.localeCompare(a.edited) || a.id.localeCompare(b.id));
}

export function writeMotivation(m: Motivation, dir: string = motivationsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${m.id}.md`);
  writeFileSync(path, serializeEntity(motivationToEntity(m), { fieldOrder: MOT_ORDER }));
  return path;
}

// ---------------------------------------------------------------- versions

/** An approved revision of a letter, as CV versions are (roadmap 1.7). */
export type LetterVersion = {
  id: string;
  letter: string;
  revision: number;
  approved: string;
  reviewed: string;
  model?: string;
  accepted: JudgeFinding[];
  draft: LetterDraft;
  sent?: string;
  application?: string;
};

const VERSION_ORDER = ["letter", "revision", "approved", "reviewed", "model", "accepted", "sent", "application", "job", "fit", "motivation", "relocation", "created", "edited"] as const;
const SEP = " | ";
const text = (v: Value | undefined): string => (typeof v === "string" ? v : "");
const list = (v: Value | undefined): string[] => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []);

export function letterVersionToEntity(v: LetterVersion): EntityFile {
  const d = v.draft;
  const fields: Fields = { letter: v.letter, revision: String(v.revision), approved: v.approved, reviewed: v.reviewed };
  if (v.model) fields.model = v.model;
  if (v.accepted.length) fields.accepted = v.accepted.map((f) => [f.at, f.reason.replaceAll(SEP, " / "), f.text].join(SEP));
  if (v.sent) fields.sent = v.sent;
  if (v.application) fields.application = v.application;
  Object.assign(fields, { job: d.job, fit: d.fit, motivation: d.motivation, relocation: String(d.relocation), created: d.created, edited: d.edited });
  return { id: v.id, kind: "letter-version", fields, body: letterToMarkdown(d) };
}

export function entityToLetterVersion(e: EntityFile): LetterVersion {
  const f = e.fields;
  const revision = Number(text(f.revision)) || 0;
  const letter = text(f.letter);
  return {
    id: e.id,
    letter,
    revision,
    approved: text(f.approved),
    reviewed: text(f.reviewed),
    ...(text(f.model) ? { model: text(f.model) } : {}),
    accepted: list(f.accepted).map((s) => {
      const [at = "", reason = "", ...rest] = s.split(SEP);
      return { at, reason, text: rest.join(SEP) };
    }),
    draft: {
      id: letter,
      job: text(f.job),
      fit: text(f.fit),
      motivation: text(f.motivation),
      relocation: text(f.relocation) === "true",
      revision,
      created: text(f.created),
      edited: text(f.edited),
      ...markdownToLetter(e.body),
    },
    ...(text(f.sent) ? { sent: text(f.sent) } : {}),
    ...(text(f.application) ? { application: text(f.application) } : {}),
  };
}

export function readLetterVersion(letter: string, revision: number, dir: string = lettersDir()): LetterVersion | undefined {
  const path = join(letterVersionsDir(dir), `${letterVersionId(letter, revision)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "letter-version" ? entityToLetterVersion(entity) : undefined;
}

/** A letter's versions, newest revision first. */
export function readLetterVersions(letter: string, dir: string = lettersDir()): LetterVersion[] {
  const vdir = letterVersionsDir(dir);
  if (!existsSync(vdir)) return [];
  const own = new RegExp(`^${letter}-r(\\d+)\\.md$`);
  return readdirSync(vdir)
    .map((f) => f.match(own))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => readLetterVersion(letter, Number(m[1]), dir))
    .filter((v): v is LetterVersion => !!v)
    .sort((a, b) => b.revision - a.revision);
}

export function writeLetterVersion(v: LetterVersion, dir: string = lettersDir()): string {
  const vdir = letterVersionsDir(dir);
  mkdirSync(vdir, { recursive: true });
  const path = join(vdir, `${v.id}.md`);
  writeFileSync(path, serializeEntity(letterVersionToEntity(v), { fieldOrder: VERSION_ORDER }));
  return path;
}
