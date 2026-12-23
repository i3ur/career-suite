import { createHash } from "node:crypto";
import { resolveBankDir, v3 } from "@career/core";

/** One fact of the Evidence Bank a report may cite, and what the model sees of it. */
export type Fact = {
  /** The opaque name the model cites: E1, E2 ... */
  label: string;
  citation: v3.Citation;
  sources: string[];
  external: { group: string; kind: string; field: string; value: string | string[]; routes: { name: string; status: string; paths: string[][] }[]; [key: string]: unknown };
};

export type GapBank = {
  facts: Fact[];
  /** The bank the facts came from. */
  snapshot?: () => v3.Snapshot;
};

/** The bank folder: bank/ in the data folder (CAREER_DATA or .career-data). */
export function bankDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolveBankDir({ env });
}

export function loadGapBank(dir: string = bankDir()): GapBank {
  return evaluationBank(v3.readBankV3(dir));
}

/** The bank as the model reads it: one line per fact. */
export function renderBank(bank: GapBank): string {
  return bank.facts.map(f => "[" + f.label + "] " + JSON.stringify(f.external)).join("\n");
}

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Every fact the model may read. The person's identity and Sources stay local. */
export function evaluationBank(bank: v3.Snapshot): GapBank {
  const identity = v3.identifies(bank);
  const values = v3.usableFacts(bank).filter(f => !identity([f.value].flat().join(" ")));
  // Only opaque labels leave the process. Do not expose local IDs or collection keys.
  const groups = new Map<string, string>();
  function group(id: string) {
    if (!groups.has(id)) groups.set(id, "G" + (groups.size + 1));
    return groups.get(id)!;
  }
  for (const f of values) group(f.citation.id);
  const facts = values.map(({ citation, kind, path, value, context, sources, validity }, i) => {
    const { id } = citation;
    const field = path.replace(/^(usage|languages|education|credentials)\.([^.]+)/, (_, k, key) => k + "." + group(id + "." + key));
    const links = bank.knowledge.linksFrom(id).filter(l => groups.has(l.to) && !l.field.startsWith("usage.") && !l.field.startsWith("field_sources."))
      .map(l => [l.field, group(l.to)]);
    const routes = Object.entries(context).flatMap(([name, { status, paths }]) => {
      const known = paths.filter(route => route.every(l => groups.has(l.to))).map(route => route.map(l => group(l.to)));
      return known.length ? [{ name, status, paths: known }] : [];
    });
    return { label: "E" + (i + 1), citation, sources,
      external: { group: group(id), kind, field, value, validity, links, routes } };
  });
  return { facts, snapshot: () => bank };
}
