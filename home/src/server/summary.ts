import { resolveBankDir, readVersionedBank, v3 } from "@career/core";
import { BANK_COUNTS, type BankCountKey, type BankSummary, type Summary } from "../products.ts";
import type { ProcessManager } from "./processes.ts";

/** Counts from the selected bank. Never throws: a problem comes back as `ok: false` with a message for the page. */
export function bankSummary(bankDir: string): BankSummary {
  try {
    const selected = readVersionedBank(bankDir);
    if (selected.format === v3.FORMAT) {
      const counts = { Context: 0, Claims: 0, Sources: 0 };
      for (const { frontmatter: { kind } } of selected.bank.entities)
        counts[kind === "source" ? "Sources" : v3.folders[kind].startsWith("claims/") ? "Claims" : "Context"]++;
      return { ok: true, dir: bankDir, records: counts, issues: 0 };
    }
    const bank = selected.bank;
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
    dataRoot = resolveBankDir();
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  return bankSummary(dataRoot);
}

export async function summary(processes: ProcessManager): Promise<Summary> {
  return { bank: currentBankSummary(), tools: await processes.statuses() };
}
