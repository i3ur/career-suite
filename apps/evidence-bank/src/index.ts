/**
 * Evidence Bank app. Empty until phase 3 (browse and edit entities); for now it
 * only proves an app can use the shared core.
 */
import { v2 } from "@career/core";

export function describeBank(bankDir: string): string {
  const counts = v2.readBankV2(bankDir).counts();
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return `${total - counts.note} entities, ${counts.note} notes`;
}
