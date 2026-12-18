import { existsSync } from "node:fs";
import { join } from "node:path";
import { serializeEntity, type EntityFile, type Fields } from "./file.ts";
import { CORE_ROLE_TAGS } from "./kinds.ts";
import { requireV2 } from "../versioned-bank.ts";
import { type BankV2 } from "./read.ts";
import { validate } from "./schema.ts";
import { entityPath, writeEntity } from "./write.ts";

/**
 * `bank new claim`: one new Claim and the confirmed note it cites, from what
 * the user told the agent (the bank-claim skill). Code picks the ids, links
 * the note as evidence and stamps `checked`; it never writes a wording or an
 * approval: wordings go through bank-wording, approval is the user's.
 */
export interface NewClaimInput {
  /** What the Claim is about, in id form: `CHAT-BOT`. Becomes part of both ids. */
  topic: string;
  /** Id prefix after `CLM-`, when neither the type nor a linked Role gives one. */
  prefix?: string;
  claim: Record<string, unknown>;
  note: { title: string; body: string; source?: string };
}

export interface NewClaimResult {
  claim: EntityFile & { file: string };
  note: EntityFile & { file: string };
  /** The files as they are (or would be, on a dry run) written. */
  texts: { claim: string; note: string };
  written: boolean;
}

export class NewClaimError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join("; "));
  }
}

/** Fields code sets itself; the input must not carry them. */
const REFUSED_FIELDS: Record<string, string> = {
  id: "code picks the id",
  kind: "it is always claim",
  wording: "wordings are written and approved with the bank-wording skill",
  approved: "only `bank approve` writes it, after the user approves",
  checked: "code sets it to today",
};

/** Id prefix per Claim type, when the type alone decides it. */
const TYPE_PREFIX: Record<string, string> = { skill: "SKILL", profile: "PROFILE", application: "APP" };

const ID_PART = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;

const asText = (value: unknown): string | string[] | undefined =>
  typeof value === "string" ? value : Array.isArray(value) && value.every((v) => typeof v === "string") ? (value as string[]) : undefined;

/** The part after `CLM-`, before the topic: from the input, the type, or the first linked Role (`ROLE-ACME-2020` → `ACME`). */
function claimPrefix(input: NewClaimInput, type: unknown, links: string[], bank: BankV2): string | undefined {
  if (input.prefix) return input.prefix;
  if (typeof type === "string" && TYPE_PREFIX[type]) return TYPE_PREFIX[type];
  const role = links.find((id) => bank.get(id)?.kind === "role");
  return role?.replace(/^ROLE-/, "").replace(/-\d{4}$/, "");
}

function nextClaimId(bank: BankV2, base: string): string {
  for (let n = 1; ; n++) {
    const id = `${base}-${String(n).padStart(2, "0")}`;
    if (!bank.get(id) && !existsSync(join(bank.dir, entityPath({ id, kind: "claim" })))) return id;
  }
}

function nextNoteId(bank: BankV2, base: string): string {
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!bank.get(id) && !existsSync(join(bank.dir, entityPath({ id, kind: "note" })))) return id;
  }
}

/**
 * Builds the Claim and note, checks them, and writes both, or neither when
 * anything is wrong (NewClaimError lists every problem). `dryRun` checks and
 * returns the texts without writing.
 */
export function newClaim(bankDir: string, input: NewClaimInput, options: { today?: string; dryRun?: boolean } = {}): NewClaimResult {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const bank = requireV2(bankDir);
  const problems: string[] = [];

  const topic = typeof input.topic === "string" ? input.topic : "";
  if (!ID_PART.test(topic)) problems.push("topic: must be capital letters, digits and -, like CHAT-BOT");
  if (input.prefix !== undefined && !ID_PART.test(input.prefix)) problems.push("prefix: must be capital letters, digits and -, like PERSONAL");
  const claimIn = input.claim && typeof input.claim === "object" ? input.claim : {};
  const noteIn = input.note && typeof input.note === "object" ? input.note : ({} as NewClaimInput["note"]);
  for (const [field, why] of Object.entries(REFUSED_FIELDS)) {
    if (field in claimIn) problems.push(`claim.${field}: not allowed; ${why}`);
  }

  const fields: Fields = {};
  for (const [key, value] of Object.entries(claimIn)) {
    if (key in REFUSED_FIELDS || value === undefined || value === null) continue;
    const text = asText(value);
    if (text === undefined) problems.push(`claim.${key}: must be text or a list of text`);
    else fields[key] = text;
  }
  const links = Array.isArray(fields.links) ? fields.links : [];
  for (const target of links) if (!bank.get(target)) problems.push(`claim.links: ${target} does not exist`);
  const roleTags = Array.isArray(fields.role_tags) ? fields.role_tags : [];
  if (roleTags.length > 0 && !roleTags.some((tag) => (CORE_ROLE_TAGS as readonly string[]).includes(tag))) {
    problems.push(`claim.role_tags: needs one core tag: ${CORE_ROLE_TAGS.join(", ")}`);
  }
  const extraEvidence = Array.isArray(fields.evidence) ? fields.evidence : typeof fields.evidence === "string" ? [fields.evidence] : [];
  for (const cited of extraEvidence) {
    if (cited.startsWith("UCN-") && bank.get(cited)?.kind !== "note") problems.push(`claim.evidence: note ${cited} does not exist`);
  }
  for (const source of Array.isArray(fields.sources) ? fields.sources : []) {
    if (!existsSync(join(bank.dir, source))) problems.push(`claim.sources: ${source} does not exist`);
  }

  const prefix = claimPrefix(input, fields.type, links, bank);
  if (!prefix && ID_PART.test(topic)) problems.push("prefix: link a Role in claim.links, or give a prefix");
  if (problems.length > 0) throw new NewClaimError(problems);

  const noteId = nextNoteId(bank, `UCN-${today}-${topic.toLowerCase()}`);
  const claimId = nextClaimId(bank, `CLM-${prefix}-${topic}`);
  const noteFields: Fields = { date: today, title: noteIn.title };
  if (noteIn.source !== undefined) noteFields.source = noteIn.source;
  const note = { id: noteId, kind: "note", fields: noteFields, body: typeof noteIn.body === "string" ? noteIn.body : "" };
  const claim = {
    id: claimId,
    kind: "claim",
    fields: { ...fields, evidence: [noteId, ...extraEvidence.filter((id) => id !== noteId)], checked: today },
    body: "",
  };

  for (const message of validate("note", { id: note.id, kind: note.kind, ...note.fields })) problems.push(`note: ${message}`);
  if (!note.body.trim()) problems.push("note.body: must hold the user's words");
  for (const message of validate("claim", { id: claim.id, kind: claim.kind, ...claim.fields })) problems.push(`claim: ${message}`);
  if (problems.length > 0) throw new NewClaimError(problems);

  const texts = { claim: serializeEntity(claim), note: serializeEntity(note) };
  if (!options.dryRun) {
    writeEntity(bank.dir, note);
    writeEntity(bank.dir, claim);
  }
  return {
    claim: { ...claim, file: entityPath(claim) },
    note: { ...note, file: entityPath(note) },
    texts,
    written: !options.dryRun,
  };
}

/**
 * `bank new role`: one new Role, from what the user told the agent (the
 * bank-intake skill). Code picks the id, `ROLE-<EMPLOYER>-<start year>`, and
 * stamps `checked`. A Role has no note and no wording.
 */
export interface NewRoleInput {
  employer: string;
  title: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD. */
  start: string;
  /** Same shape, or `present`. */
  end: string;
  location?: string;
  cv_note?: string;
  /** Id part instead of the employer's name (capital letters and digits only), when two Roles share an employer and a start year. */
  key?: string;
}

export interface NewRoleResult {
  role: EntityFile & { file: string };
  text: string;
  written: boolean;
}

const ROLE_KEY = /^[A-Z0-9]+$/;

export function newRole(bankDir: string, input: NewRoleInput, options: { today?: string; dryRun?: boolean } = {}): NewRoleResult {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const bank = requireV2(bankDir);
  const problems: string[] = [];
  const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

  const employer = text(input.employer);
  const key = input.key ?? employer.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!ROLE_KEY.test(key)) problems.push("key: capital letters and digits only; give `key` when the employer's name has none");
  const year = /^\d{4}/.exec(text(input.start))?.[0];
  const fields: Fields = { employer, title: text(input.title), start: text(input.start), end: text(input.end) };
  for (const field of ["location", "cv_note"] as const) if (text(input[field])) fields[field] = text(input[field]);
  fields.checked = today;
  const id = `ROLE-${key}-${year ?? ""}`;
  if (bank.get(id) || existsSync(join(bank.dir, entityPath({ id, kind: "role" })))) {
    problems.push(`${id} exists already; give \`key\` to tell the two Roles apart`);
  }
  for (const message of validate("role", { id, kind: "role", ...fields })) problems.push(message);
  if (problems.length > 0) throw new NewClaimError(problems);

  const role = { id, kind: "role", fields, body: "" };
  const written = serializeEntity(role);
  if (!options.dryRun) writeEntity(bank.dir, role);
  return { role: { ...role, file: entityPath(role) }, text: written, written: !options.dryRun };
}
