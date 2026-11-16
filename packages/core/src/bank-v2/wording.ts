import { createHash } from "node:crypto";

/**
 * Wording approval. Code doesn't judge a wording's verbs or numbers: you
 * approve each wording (with the bank-wording skill), and `bank approve`
 * stores a stamp on the Claim. The stamp is a short hash of the statement
 * and the wordings, so `bank check` can tell when either changed after you
 * approved them.
 */

/** Collapses runs of whitespace and trims, so reflowing a line or `bank fmt` never breaks a stamp. */
const normalize = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * The approval stamp of a statement and its wordings: 12 hex characters.
 * Wording order doesn't matter; visibility, links and other fields are not part of it.
 */
export function approvalHash(statement: string, wordings: readonly string[]): string {
  const input = JSON.stringify([normalize(statement), [...wordings].map(normalize).sort()]);
  return createHash("sha256").update(input).digest("hex").slice(0, 12);
}
