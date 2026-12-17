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

export function checkSuccessor(old: Fields, next: Fields) {
  const start = next.valid_from ?? next.valid_until;
  if (start && [old.valid_from, old.valid_until].some(d => d && compare(d, start) > 0)) {
    throw new Error(`${next.id}.supersedes: validity conflicts with ${old.id}`);
  }
}

export type Validity = "applicable" | "inactive" | "uncertain";

// Validity concerns a position or fact. Neither event dates nor confirmation
// dates are evidence of the exact transition from one position to the next.
export function validity(f: Fields, successors: Fields[], asOf?: string): Validity {
  const day = z.iso.date().parse(asOf ?? new Date().toISOString().slice(0, 10));
  const { valid_from: start, valid_until: end } = f;
  if ((start && compare(day, start) < 0) || (end && compare(day, end) > 0)) return "inactive";
  let uncertain = [start, end].some(d => d && d.length < day.length && day.startsWith(d));
  if (asOf && !start && "supersedes" in f && f.supersedes) uncertain = true;
  for (const next of successors) {
    if (!next.valid_from) {
      if (!asOf || (next.valid_until && compare(day, next.valid_until) > 0)) return "inactive";
      uncertain = true;
    } else if (compare(day, next.valid_from) > 0 || day === next.valid_from) return "inactive";
    else if (day.startsWith(next.valid_from)) uncertain = true;
  }
  return uncertain ? "uncertain" : "applicable";
}
