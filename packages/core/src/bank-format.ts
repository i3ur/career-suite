import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMarkdown } from "./bank-v3/file.ts";
import { bankSchema, FORMAT } from "./bank-v3/schemas.ts";

/** The manifest in the bank folder. It names the bank's format. */
export const BANK_FILE = "bank.md";

export class BankFormatError extends Error {}

/** Refuses a bank whose manifest is missing, broken or names another format. */
export function checkBankFormat(dir: string): void {
  try {
    const { frontmatter } = parseMarkdown(readFileSync(join(dir, BANK_FILE), "utf8"));
    if (frontmatter.format !== FORMAT) throw new Error(`expected ${FORMAT}, found ${frontmatter.format ?? "none"}`);
    bankSchema.parse(frontmatter);
  } catch (error) {
    throw new BankFormatError(`${BANK_FILE}: format: ${(error as Error).message}`);
  }
}
