import { createHash } from "node:crypto";

/**
 * Learn from sent CVs: when two sent CVs reword the same evidence the same way
 * by hand, propose that wording for reuse. You accept or decline each
 * proposal. The CV app finds and applies them (apps/cv/src/v3/learn.ts).
 */

export type LearnProposal = {
  id: string;
  /** The citations of the reworded line. */
  claim: string;
  /** The proposed wording. */
  value: string;
  /** The approved wording now, or "". */
  current: string;
  /** Sent CVs that carry this wording. */
  sources: string[];
};

/** "&" as "and", one space, no final period, case-folded. */
export function learnNorm(text: string): string {
  return text
    .replace(/\s+&\s+/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .trim()
    .toLowerCase();
}

/** Stable, because declined proposals are kept by id. */
export function learnProposalId(claim: string, value: string): string {
  return `L-${createHash("sha1").update(`cv-app|wording|${claim}|${learnNorm(value)}`).digest("hex").slice(0, 6)}`;
}
