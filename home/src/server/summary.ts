import { join } from "node:path";
import { resolveDataRoot, v2 } from "@career/core";
import { BANK_COUNTS, type BankCountKey, type BankSummary, type Summary } from "../products.ts";
import type { ProcessManager } from "./processes.ts";

/** Counts from a Bank v2 folder. Never throws: a problem comes back as `ok: false` with a message for the page. */
export function bankSummary(bankDir: string): BankSummary {
  try {
    const bank = v2.readBankV2(bankDir);
    const all = bank.counts();
    const counts = Object.fromEntries(BANK_COUNTS.map(({ key }) => [key, all[key]])) as Record<BankCountKey, number>;
    return { ok: true, dir: bank.dir, counts, issues: bank.issues.length };
  } catch (error) {
    return { ok: false, dir: bankDir, error: (error as Error).message };
  }
}

/** The bank folder from CAREER_DATA or .career-data, then its counts. */
export function currentBankSummary(): BankSummary {
  let dataRoot: string;
  try {
    dataRoot = resolveDataRoot();
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  return bankSummary(join(dataRoot, "bank"));
}

export async function summary(processes: ProcessManager): Promise<Summary> {
  return { bank: currentBankSummary(), tools: await processes.statuses() };
}
