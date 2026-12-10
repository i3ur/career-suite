/**
 * Read one field value of an entity file (or a simple TOML value) as text or
 * as a list. The one copy of these helpers; don't write local ones.
 */

/** The text, else "". */
export function fieldText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** The text, else undefined. */
export function fieldString(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** A list as it is, one text as a list of one; an empty text gives no items. */
export function fieldList(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]) : typeof v === "string" && v ? [v] : [];
}

/** Like `fieldList`, but an empty text stays one empty item (bank reading relies on this). */
export function fieldListKeepEmpty(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]) : typeof v === "string" ? [v] : [];
}
