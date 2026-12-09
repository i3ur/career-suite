import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields, type Value } from "./bank-v2/file.ts";
import type { BankV2, Claim, Role } from "./bank-v2/read.ts";
import { citableIn, cvEligible, cvsDir, summaryCitable, formatRoleDate, LINE_SECTIONS, projectHeading, targetSlug, type CvDraft, type DraftLine, type DraftProject } from "./cv-draft.ts";

/**
 * Review of a CV draft (roadmap 1.5), part one: the code check. It checks only
 * what has an exact yes or no ("CV review rules" doc, roadmap 0.9); every
 * question of meaning goes to the faithfulness judge (cv-letters judge.ts).
 * Every finding blocks.
 *
 *   - every printed line cites at least one Claim
 *   - every cited id exists and is a Claim
 *   - every cited Claim may print on a CV (public_cv; identity and contact
 *     Claims may also be application_only)
 *   - no Claim outside the job's fit (when the draft has a fit); a Summary line
 *     may also cite any approved, CV-eligible Claim (`summaryCitable`)
 *   - role headings match the Role's employer and title, dates its dates
 *   - every number in a line appears in a cited Claim ("5" and "five" match)
 *   - a project's name and dates count as a line citing its lines' Claims
 */

export type ReviewCode = "no-claim" | "unknown-id" | "not-claim" | "not-public" | "not-in-fit" | "role-heading" | "role-dates" | "number";

export type ReviewFinding = {
  code: ReviewCode;
  /** `summary.0`, `skills.2`, `role.ROLE-X.1`, `role.ROLE-X` (heading) ... as checkDraft names lines. */
  at: string;
  message: string;
  claims?: string[];
};

/** A printed line, where it sits, and what it cites. */
export type ReviewLine = {
  at: string;
  section: string;
  text: string;
  claims: string[];
  /** For a role bullet: the Role's heading and dates. */
  role?: { id: string; heading: string; dates: string };
  /** For a project line: the project's printed heading. */
  project?: string;
};

/** A project's heading as a line: it says what the project's lines' Claims say, so it cites them all. */
export function projectHeadingLine(p: DraftProject): DraftLine {
  return { text: projectHeading(p), claims: [...new Set(p.bullets.flatMap((l) => l.claims))] };
}

/** Every printed line except role headings and dates, which the code checks against the Role; project headings included. */
export function reviewLines(draft: CvDraft): ReviewLine[] {
  const out: ReviewLine[] = [];
  for (const s of LINE_SECTIONS) draft[s].forEach((l, i) => out.push({ at: `${s}.${i}`, section: s, text: l.text, claims: l.claims }));
  for (const r of draft.roles)
    r.bullets.forEach((l, i) =>
      out.push({ at: `role.${r.role}.${i}`, section: "experience", text: l.text, claims: l.claims, role: { id: r.role, heading: r.heading, dates: r.dates } }),
    );
  (draft.projects ?? []).forEach((p, n) => {
    const h = projectHeadingLine(p);
    out.push({ at: `project.${n}`, section: "projects", text: h.text, claims: h.claims });
    p.bullets.forEach((l, i) => out.push({ at: `project.${n}.${i}`, section: "projects", text: l.text, claims: l.claims, project: h.text }));
  });
  return out;
}

// ---------------------------------------------------------------- numbers

const NUMBER_WORDS: Record<string, string> = Object.fromEntries([
  ..."one two three four five six seven eight nine ten eleven twelve".split(" ").map((w, i) => [w, String(i + 1)]),
  ["twenty", "20"],
]);
const NUMBER_WORD = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b`, "gi");
// A number on its own: not part of a name like S3, B1, 3D or X-Ray 2.
const NUMBER = /(?<![\p{L}\d.])\d+(?:[.,]\d+)*(?![\p{L}\d])/gu;

/** The numbers a text states, spelled-out ones as digits ("five" → "5"). */
export function numbersIn(text: string): string[] {
  const digits = text.replace(NUMBER_WORD, (w) => NUMBER_WORDS[w.toLowerCase()]!);
  return [...new Set([...digits.matchAll(NUMBER)].map((m) => m[0].replace(/,(?=\d{3}\b)/g, "")))];
}

export function claimNumbers(c: Pick<Claim, "statement" | "wording">): Set<string> {
  return new Set([c.statement, ...(c.wording ?? [])].flatMap(numbersIn));
}

// ---------------------------------------------------------------- the check

export function roleHeading(r: Pick<Role, "employer" | "title">): string {
  return `${r.employer} — ${r.title}`;
}

export function roleDates(r: Pick<Role, "start" | "end">): string {
  return `${formatRoleDate(String(r.start))}–${formatRoleDate(String(r.end))}`;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The code check. `allowed` is the set of Claims the job's fit allows
 * (`allowedClaims`) plus those the user added to the draft; leave it out for a
 * draft with no fit.
 */
export function codeCheck(draft: CvDraft, bank: BankV2, allowed?: Set<string>): ReviewFinding[] {
  const eligible = cvEligible(bank);
  const findings: ReviewFinding[] = [];
  const add = (f: ReviewFinding) => findings.push(f);

  const summary = summaryCitable(bank);
  const checkCites = (at: string, claims: string[]): Claim[] => {
    const unknown = claims.filter((id) => !bank.get(id));
    if (unknown.length) add({ code: "unknown-id", at, claims: unknown, message: `No such id in the bank: ${unknown.join(", ")}.` });
    const notClaim = claims.filter((id) => bank.get(id) && bank.get(id)!.kind !== "claim");
    if (notClaim.length) add({ code: "not-claim", at, claims: notClaim, message: `Not a Claim: ${notClaim.join(", ")}.` });
    const isClaim = claims.filter((id) => bank.get(id)?.kind === "claim");
    const hidden = isClaim.filter((id) => !eligible.has(id));
    if (hidden.length)
      add({ code: "not-public", at, claims: hidden, message: `Not a Claim a CV may print (public_cv, or identity and contact): ${hidden.join(", ")}.` });
    const may = allowed && citableIn(at.split(".")[0]!, allowed, summary);
    const outside = may ? isClaim.filter((id) => !may.has(id) && eligible.has(id)) : [];
    if (outside.length)
      add({
        code: "not-in-fit",
        at,
        claims: outside,
        message: `Outside this job's fit: ${outside.join(", ")}. Add it to this CV on purpose (claim add, on the user's say-so) or delete the line.`,
      });
    return isClaim.map((id) => eligible.get(id)).filter((c): c is Claim => !!c);
  };

  const checkLine = (at: string, l: DraftLine) => {
    if (!l.claims.length) {
      add({ code: "no-claim", at, message: "This line cites no Claim." });
      return;
    }
    const cited = checkCites(at, l.claims);
    const backed = new Set(cited.flatMap((c) => [...claimNumbers(c)]));
    const loose = numbersIn(l.text).filter((n) => !backed.has(n));
    if (loose.length)
      add({ code: "number", at, message: `No cited Claim states ${loose.map((n) => `"${n}"`).join(", ")}.` });
  };

  for (const s of LINE_SECTIONS) draft[s].forEach((l, i) => checkLine(`${s}.${i}`, l));
  for (const r of draft.roles) {
    const at = `role.${r.role}`;
    const entity = bank.get(r.role);
    if (!entity || entity.kind !== "role") add({ code: "role-heading", at, message: `"${r.heading}" names no Role in the bank (${r.role || "no id"}).` });
    else {
      const role = bank.roles().find((x) => x.id === r.role)!;
      if (norm(r.heading) !== roleHeading(role))
        add({ code: "role-heading", at, message: `The heading must read "${roleHeading(role)}", as the Role says.` });
      if (norm(r.dates) !== roleDates(role)) add({ code: "role-dates", at, message: `The dates must read "${roleDates(role)}", as the Role says.` });
    }
    checkCites(at, r.claims);
    r.bullets.forEach((l, i) => checkLine(`${at}.${i}`, l));
  }
  (draft.projects ?? []).forEach((p, n) => {
    checkLine(`project.${n}`, projectHeadingLine(p));
    p.bullets.forEach((l, i) => checkLine(`project.${n}.${i}`, l));
  });
  return findings;
}

// ---------------------------------------------------------------- the saved review

/** A judge finding: a line that says more than its cited Claims support. */
export type JudgeFinding = { at: string; text: string; reason: string };

/**
 * The latest review of a job's CV, saved beside it as `cvs/REVIEW-<job>.md`
 * (kind cv-review): which revision it checked, both parts' findings, and the
 * model that judged. A review of an older revision is out of date.
 */
export type CvReview = {
  id: string;
  cv: string;
  revision: number;
  checked: string;
  /** clean: no finding; blocked: a finding to fix. */
  result: "clean" | "blocked";
  code: ReviewFinding[];
  judge: JudgeFinding[];
  /** Lines the judge read (lines in their own words). */
  judged: number;
  model?: string;
};

export function cvReviewId(target: string): string {
  return `REVIEW-${targetSlug(target)}`;
}

const REVIEW_ORDER = ["cv", "revision", "checked", "result", "judged", "model", "code", "judge"] as const;
// One finding per list item: `<at> | <code> | <message>`, `<at> | <reason> | <text>`.
const SEP = " | ";

/** A letter's review (roadmap 1.8) has the same shape; its kind says which it is. */
export function reviewKind(draftId: string): "cv-review" | "letter-review" {
  return draftId.startsWith("LETTER-") ? "letter-review" : "cv-review";
}

export function reviewToEntity(review: CvReview): EntityFile {
  const fields: Fields = {
    cv: review.cv,
    revision: String(review.revision),
    checked: review.checked,
    result: review.result,
    judged: String(review.judged),
  };
  if (review.model) fields.model = review.model;
  if (review.code.length) fields.code = review.code.map((f) => [f.at, f.code, f.message].join(SEP));
  if (review.judge.length) fields.judge = review.judge.map((f) => [f.at, f.reason.replaceAll(SEP, " / "), f.text].join(SEP));
  const lines = [
    `Review of ${review.cv}, revision ${review.revision}: ${review.result}.`,
    "",
    "## Code check",
    "",
    ...(review.code.length ? review.code.map((f) => `- \`${f.at}\` ${f.code}: ${f.message}`) : ["Nothing found."]),
    "",
    "## Faithfulness judge",
    "",
    ...(review.judge.length ? review.judge.map((f) => `- \`${f.at}\` "${f.text}": ${f.reason}`) : [`Nothing found in ${review.judged} lines in their own words.`]),
  ];
  return { id: review.id, kind: reviewKind(review.cv), fields, body: lines.join("\n") };
}

const list = (v: Value | undefined): string[] => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []);
const text = (v: Value | undefined): string => (typeof v === "string" ? v : "");

export function entityToReview(entity: EntityFile): CvReview {
  const f = entity.fields;
  const split = (s: string) => {
    const [a = "", b = "", ...rest] = s.split(SEP);
    return [a, b, rest.join(SEP)] as const;
  };
  return {
    id: entity.id,
    cv: text(f.cv),
    revision: Number(text(f.revision)) || 0,
    checked: text(f.checked),
    result: text(f.result) === "clean" ? "clean" : "blocked",
    judged: Number(text(f.judged)) || 0,
    ...(text(f.model) ? { model: text(f.model) } : {}),
    code: list(f.code).map((s) => {
      const [at, code, message] = split(s);
      return { at, code: code as ReviewCode, message };
    }),
    judge: list(f.judge).map((s) => {
      const [at, reason, line] = split(s);
      return { at, reason, text: line };
    }),
  };
}

export function readReview(jobId: string, dir: string = cvsDir()): CvReview | undefined {
  const path = join(dir, `${cvReviewId(jobId)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "cv-review" || entity.kind === "letter-review" ? entityToReview(entity) : undefined;
}

export function writeReview(review: CvReview, dir: string = cvsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${review.id}.md`);
  writeFileSync(path, serializeEntity(reviewToEntity(review), { fieldOrder: REVIEW_ORDER }));
  return path;
}
