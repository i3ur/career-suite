import { targetSlug } from "./cv-draft.ts";

/**
 * Review of a CV draft: the shape of its findings, and the numbers a line
 * states. The CV app runs the code check and the faithfulness judge
 * (apps/cv/src/v3).
 */

export type ReviewCode = "no-claim" | "unknown-id" | "not-public" | "not-in-fit" | "role-heading" | "number";

export type ReviewFinding = {
  code: ReviewCode;
  /** `summary.0`, `skills.2`, `role.ROLE-X.1`, `role.ROLE-X` (heading) ... */
  at: string;
  message: string;
  claims?: string[];
};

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

// ---------------------------------------------------------------- the saved review

/** A judge finding: a line that says more than its cited Claims support. */
export type JudgeFinding = { at: string; text: string; reason: string };

/**
 * The latest review of a job's CV, saved beside it: which revision it checked, both parts' findings, and the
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
