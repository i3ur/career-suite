/**
 * Evidence Bank app (phase 3). Server side: the API the home screen mounts
 * under /api/bank. The page is `@career/evidence-bank/client`.
 */
import { readVersionedBank } from "@career/core";

export * from "./api.ts";
export * from "./claims.ts";
export type * from "./view.ts";

export function describeBank(bankDir: string): string {
  const selected = readVersionedBank(bankDir);
  if (selected.format === "evidence-bank/3") return selected.bank.entities.length + " confirmed records";
  const counts = selected.bank.counts();
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return `${total - counts.note} entities, ${counts.note} notes`;
}
