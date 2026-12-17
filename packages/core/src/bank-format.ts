import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BANK_FILE, FORMAT as V2 } from "./bank-v2/kinds.ts";
import { BankFormatError } from "./bank-v2/read.ts";
import { parseMarkdown } from "./bank-v3/file.ts";
import { bankSchema, FORMAT as V3 } from "./bank-v3/schemas.ts";

export function detectBankFormat(dir: string): typeof V2 | typeof V3 {
  try {
    const { frontmatter } = parseMarkdown(readFileSync(join(dir, BANK_FILE), "utf8"));
    if (frontmatter.format === V2) return V2;
    if (frontmatter.format !== V3) throw new Error(`missing or unsupported format ${frontmatter.format ?? ""}`);
    bankSchema.parse(frontmatter);
    return V3;
  } catch (error) {
    throw new BankFormatError(`${BANK_FILE}: format: ${(error as Error).message}`);
  }
}
