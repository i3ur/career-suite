/**
 * Read one field value of an entity file (or a simple TOML value) as text or
 * as a list. The one copy of these helpers; don't write local ones.
 */

/** The text, else "". */
export function fieldText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** A list as it is, one text as a list of one; an empty text gives no items. */
export function fieldList(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]) : typeof v === "string" && v ? [v] : [];
}
