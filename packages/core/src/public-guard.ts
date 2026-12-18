import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readVersionedBank } from "./versioned-bank.ts";
import { checkBank } from "./bank-v2/check.ts";
import { DataRootError, resolveDataRoot } from "./data-root.ts";
import { dataFolder } from "./data-folder.ts";

/**
 * Public guard: this repo is public, so commits must not carry personal data.
 *
 * The personal terms are never written in this repo. They come from the data
 * folder at run time:
 *  - v3 identity, contact and profile fields, issuers, employers, customers and product organisations;
 *  - v2: every Role's employer, the name Claim (`CLM-…-NAME-…`, tagged
 *    `identity`) and each word of it, and the emails, profile links and phone
 *    numbers in Claims tagged `contact`;
 *  - `<data>/public-guard.txt`: one extra term per line (companies you applied
 *    to, nicknames, places). A line `!term` allows a term again, for a word
 *    that is also an ordinary word here (an engine, a library). `#` starts a
 *    comment.
 * Without a data folder only the generic checks run: secrets, private paths,
 * real-looking emails, binary documents and the commit identity.
 */

export const GUARD_FILE = "public-guard.txt";

export interface Finding {
  /** File path, or "commit message" / "author" / "committer". */
  where: string;
  line?: number;
  rule: string;
  /** What matched, shortened. */
  match: string;
}

export interface GuardTerms {
  terms: string[];
  /** Where the terms came from, for the summary line. */
  source: string;
}

/** Emails that may appear in the repo: placeholders (example.com, reserved .test/.example/.invalid TLDs) and no-reply addresses. */
const SAFE_EMAIL = /@(example\.(com|org|net)|[a-z0-9.-]+\.(test|example|invalid|localhost)|users\.noreply\.github\.com|anthropic\.com|github\.com)$|^(noreply|no-reply)@/i;
/** Email addresses allowed as commit author or committer. */
const SAFE_IDENTITY = /@users\.noreply\.github\.com$|^noreply@(anthropic|github)\.com$/i;

const SECRETS: [string, RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["OpenAI key", /\bsk-(proj-)?[A-Za-z0-9]{32,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["secret assignment", /\b(api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["'][^"'\s]{12,}["']/i],
];

/** A home folder with a real user name in it (`/Users/me` and `/home/user` are placeholders). */
const HOME_PATH = /(?:\/Users|\/home)\/(?!me\b|user\b|you\b|runner\b|USER\b|<)[A-Za-z0-9._-]{2,}/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Files that never belong in this repo. */
const BLOCKED_FILE: [string, RegExp][] = [
  ["data folder pointer", /(^|\/)\.career-data$/],
  ["env file", /(^|\/)\.env(\.[^/]*)?$/],
];
const DOCUMENT = /\.(pdf|docx?|odt|rtf|pages|epub)$/i;
/** Where binary documents may live: test fixtures only. */
const FIXTURE_DIR = /(^|\/)(test|tests)\/fixtures\//;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A term as a pattern: case-insensitive, not inside a longer word, spaces match `_`, `-` or `.` too. */
export function termPattern(term: string): RegExp {
  const body = term
    .trim()
    .split(/[\s_.-]+/)
    .map(escape)
    .join("[\\s_.-]+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "iu");
}

/** Parses public-guard.txt: terms, and `!term` lines that allow a term again. */
export function parseGuardFile(text: string): { deny: string[]; allow: string[] } {
  const deny: string[] = [];
  const allow: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("!")) allow.push(line.slice(1).trim());
    else deny.push(line);
  }
  return { deny, allow };
}

/** What to guard in a contact line: emails, profile links and phone numbers. */
export function contactPieces(text: string): string[] {
  const emails = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  const links = (text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s,;|)]+/gi) ?? []).map((link) => link.replace(/[.]+$/, ""));
  const phones = (text.match(/\+?\d[\d ()-]{7,}\d/g) ?? []).map((phone) => phone.trim());
  return [...emails, ...links.filter((link) => !link.includes("@")), ...phones];
}

/** The name from an identity Claim: its first line part, when it looks like a name. */
export function namePieces(text: string): string[] {
  const name = text.split(/\s*[|·•,]\s*/)[0]!.trim().replace(/[.]$/, "");
  if (!/^[\p{Lu}][\p{L}'-]+(?: [\p{Lu}][\p{L}'-]+){1,3}$/u.test(name)) return [];
  return [name, ...name.split(" ").filter((word) => word.length >= 4)];
}

/** The personal terms from the data folder; empty when there is none. */
export function loadGuardTerms(options: { dataRoot?: string } = {}): GuardTerms {
  let root: string;
  try {
    root = options.dataRoot ?? resolveDataRoot();
  } catch (error) {
    if (!(error instanceof DataRootError)) throw error;
    return { terms: [], source: "no data folder: generic checks only" };
  }
  const deny = new Set<string>();
  const allow = new Set<string>();
  const sources: string[] = [];
  const bankDir = dataFolder(root).bank;
  try {
    const selected = readVersionedBank(bankDir);
    if (selected.format === "evidence-bank/3") {
      for (const { frontmatter: f } of selected.bank.entities) {
        if (f.kind === "person") {
          deny.add(f.name);
          f.name.split(/\s+/).filter(word => word.length >= 4).forEach(word => deny.add(word));
          for (const { value } of Object.values(f.contacts ?? {})) {
            deny.add(value);
            contactPieces(value).forEach(piece => deny.add(piece));
          }
          for (const { url } of Object.values(f.profiles ?? {})) {
            deny.add(url);
            contactPieces(url).forEach(piece => deny.add(piece));
          }
          for (const entry of [...Object.values(f.education ?? {}), ...Object.values(f.credentials ?? {})])
            if (entry.issuer) deny.add(entry.issuer);
        }
        if (f.kind === "role") deny.add(f.employer);
        if (f.kind === "engagement" && f.customer) deny.add(f.customer);
        if (f.kind === "product" && f.organisation) deny.add(f.organisation);
      }
    } else {
      const bank = selected.bank;
      if (bank.issues.length || checkBank(bankDir).issues.some(i => i.level === "error")) throw new Error("Invalid bank");
      for (const role of bank.roles()) if (role.employer) deny.add(role.employer);
      for (const claim of bank.claims()) {
        const tags = claim.role_tags ?? [];
        const texts = [...(claim.wording ?? []), claim.statement].filter(Boolean) as string[];
        // The name Claim (CLM-…-NAME-…) prints the CV header's first line; other identity
        // Claims (location, citizenship) are sentences, so only their links and contacts count.
        if (tags.includes("identity") && claim.id.includes("-NAME-")) for (const text of texts) namePieces(text).forEach((t) => deny.add(t));
        if (tags.includes("contact")) for (const text of texts) for (const piece of contactPieces(text)) deny.add(piece);
      }
    }
    sources.push("bank");
  } catch {
    throw new Error("Public guard blocked. The configured bank is missing, invalid or unreadable. Run bank check.");
  }
  const file = join(root, GUARD_FILE);
  if (lstatSync(file, { throwIfNoEntry: false })) {
    const parsed = parseGuardFile(readFileSync(file, "utf8"));
    parsed.deny.forEach((term) => deny.add(term));
    parsed.allow.forEach((term) => allow.add(term.toLowerCase()));
    sources.push(GUARD_FILE);
  }
  const terms = [...deny].filter((term) => term.trim().length >= 3 && !allow.has(term.toLowerCase()));
  return { terms, source: sources.length ? `${sources.join(" + ")} (${terms.length} terms)` : "data folder has no bank or guard file" };
}

function short(text: string): string {
  const one = text.trim().replace(/\s+/g, " ");
  return one.length > 80 ? `${one.slice(0, 77)}...` : one;
}

/** Checks one text (an added line, a file name, a commit message line). */
export function scanText(text: string, terms: RegExp[]): { rule: string; match: string }[] {
  const found: { rule: string; match: string }[] = [];
  for (const [rule, pattern] of SECRETS) {
    const m = pattern.exec(text);
    if (m) found.push({ rule, match: short(m[0]) });
  }
  const home = HOME_PATH.exec(text);
  if (home) found.push({ rule: "private path", match: home[0] });
  for (const email of text.match(EMAIL) ?? []) {
    if (!SAFE_EMAIL.test(email)) found.push({ rule: "email address", match: email });
  }
  for (const pattern of terms) {
    const m = pattern.exec(text);
    if (m) found.push({ rule: "personal term (data folder)", match: m[0] });
  }
  return found;
}

export interface AddedLine {
  file: string;
  line: number;
  text: string;
}

/** Added lines of a unified diff (`git diff --cached -U0`), with their new line numbers. */
export function addedLines(diff: string): AddedLine[] {
  const out: AddedLine[] = [];
  let file = "";
  let next = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line.slice(4).replace(/^b\//, "");
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      continue;
    }
    if (line.startsWith("+") && file && file !== "/dev/null") {
      out.push({ file, line: next, text: line.slice(1) });
      next += 1;
    } else if (line.startsWith(" ")) next += 1;
  }
  return out;
}

/** Checks the staged changes: added lines, the added or renamed file names, and their kinds. */
export function scanStaged(input: { diff: string; files: string[]; terms: string[] }): Finding[] {
  const patterns = input.terms.map(termPattern);
  const findings: Finding[] = [];
  for (const file of input.files) {
    for (const [rule, pattern] of BLOCKED_FILE) if (pattern.test(file)) findings.push({ where: file, rule, match: file });
    if (DOCUMENT.test(file) && !FIXTURE_DIR.test(file)) findings.push({ where: file, rule: "document file (CV, letter, book?)", match: file });
    for (const hit of scanText(file, patterns)) findings.push({ where: file, rule: `${hit.rule} in file name`, match: hit.match });
  }
  for (const added of addedLines(input.diff)) {
    for (const hit of scanText(added.text, patterns)) findings.push({ where: added.file, line: added.line, ...hit });
  }
  return findings;
}

/** Checks a commit message. Lines starting with `#` are git's comments and are skipped. */
export function scanMessage(message: string, terms: string[]): Finding[] {
  const patterns = terms.map(termPattern);
  const findings: Finding[] = [];
  message.split("\n").forEach((text, index) => {
    if (text.startsWith("#")) return;
    for (const hit of scanText(text, patterns)) findings.push({ where: "commit message", line: index + 1, ...hit });
  });
  return findings;
}

/** Checks a git identity line (`Name <email> time zone`, as `git var GIT_AUTHOR_IDENT` prints it). */
export function scanIdentity(kind: "author" | "committer", ident: string, terms: string[]): Finding[] {
  const m = /^(.*?)\s*<([^>]*)>/.exec(ident);
  if (!m) return [];
  const [, name = "", email = ""] = m;
  const findings: Finding[] = [];
  if (!SAFE_IDENTITY.test(email)) findings.push({ where: kind, rule: "email not a no-reply address", match: email });
  const patterns = terms.map(termPattern);
  if (patterns.some((pattern) => pattern.test(name))) findings.push({ where: kind, rule: "personal name", match: name });
  return findings;
}

export function formatFindings(findings: Finding[]): string {
  return findings
    .map((f) => `  ${f.where}${f.line ? `:${f.line}` : ""}  ${f.rule}: ${f.match}`)
    .join("\n");
}
