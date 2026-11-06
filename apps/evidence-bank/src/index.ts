/**
 * Evidence Bank app. Empty until phase 3 (browse and edit entities); for now it
 * only proves an app can use the shared core.
 */
import { readBank } from "@career/core";

export function describeBank(bankDir: string): string {
  const { records, notes } = readBank(bankDir).counts();
  return `${records} records, ${notes} notes`;
}
