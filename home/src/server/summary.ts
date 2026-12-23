import { resolveBankDir, v3 } from "@career/core";
import type { BankSummary, Summary } from "../products.ts";
import type { ProcessManager } from "./processes.ts";

/** Counts from the bank. Never throws: a problem comes back as `ok: false` with a message for the page. */
export function bankSummary(bankDir: string): BankSummary {
  try {
    const records = { Context: 0, Claims: 0, Sources: 0 };
    for (const { frontmatter: { kind } } of v3.readBankV3(bankDir).entities)
      records[kind === "source" ? "Sources" : v3.folders[kind].startsWith("claims/") ? "Claims" : "Context"]++;
    return { ok: true, dir: bankDir, records };
  } catch (error) {
    return { ok: false, dir: bankDir, error: (error as Error).message };
  }
}

/** The bank folder from CAREER_DATA or .career-data, then its counts. */
export function currentBankSummary(): BankSummary {
  let dataRoot: string;
  try {
    dataRoot = resolveBankDir();
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  return bankSummary(dataRoot);
}

export async function summary(processes: ProcessManager): Promise<Summary> {
  return { bank: currentBankSummary(), tools: await processes.statuses() };
}
