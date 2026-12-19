import { z } from "zod";
import type { Entity } from "./schemas.ts";

type Fields = Entity["frontmatter"];
type Period = Fields["when"];

// Only compare the precision both values share. A year overlapping a month
// cannot establish a strict ordering.
function compare(a: string, b: string) {
  const n = Math.min(a.length, b.length);
  return a.slice(0, n).localeCompare(b.slice(0, n));
}

export function checkDates(f: Fields) {
  function ordered(from: string | undefined, to: string | undefined, path: string) {
    if (from && to && to !== "present" && compare(from, to) > 0) {
      throw new Error(`${f.id}.${path}: ${from} is after ${to}`);
    }
  }
  function period(value: Period, path: string) {
    if (value && typeof value === "object") ordered(value.from, value.to, path);
  }
  ordered(f.valid_from, f.valid_until, "valid_from");
  period(f.when, "when");
  if (f.kind === "person") {
    for (const [key, entry] of Object.entries(f.education ?? {})) period(entry.when, `education.${key}.when`);
    for (const [key, entry] of Object.entries(f.credentials ?? {})) {
      ordered(entry.issued, entry.expires, `credentials.${key}.expires`);
    }
  }
  if (f.kind === "skill") {
    for (const [key, entry] of Object.entries(f.usage ?? {})) period(entry.when, `usage.${key}.when`);
  }
}

export type Validity = "applicable" | "inactive" | "uncertain";

// Validity concerns a position or fact. Neither event dates nor confirmation
// dates are evidence of the exact transition from one position to the next.
export function validity(f: Fields, asOf?: string): Validity {
  const day = z.iso.date().parse(asOf ?? new Date().toISOString().slice(0, 10));
  const { valid_from: start, valid_until: end } = f;
  if ((start && compare(day, start) < 0) || (end && compare(day, end) > 0)) return "inactive";
  const uncertain = [start, end].some(d => d && d.length < day.length && day.startsWith(d));
  return uncertain ? "uncertain" : "applicable";
}
