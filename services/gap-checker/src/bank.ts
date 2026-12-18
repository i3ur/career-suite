import { createHash } from "node:crypto";
import { readVersionedBank, resolveBankDir, v2, v3 } from "@career/core";

/**
 * The part of the Evidence Bank a gap report reads, from Bank v2 through the
 * shared reader. Only Claims a public CV may print can back a report line
 * (`eligibleClaims`). Each Claim carries the job it belongs to, so the report
 * knows which work is current: Bank v2 has no Guardrails, and the old
 * "don't show this role as current" Guardrails are now the Role's end date.
 */

export type GapRole = {
  id: string;
  employer: string;
  title: string;
  start: string;
  end: string;
};

export type GapClaim = {
  id: string;
  statement: string;
  wording: string[];
  /** The Role this Claim belongs to, directly or through a Project. */
  role?: string;
};

export type GapBank = {
  facts?: Fact[];
  snapshot?: () => v3.Snapshot;
  claims: GapClaim[];
  roles: GapRole[];
};

/** The bank folder: bank/ in the data folder (CAREER_DATA or .career-data). */
export function bankDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolveBankDir({ env });
}

export function toGapBank(bank: v2.BankV2): GapBank {
  const roleIds = new Set(bank.roles().map((r) => r.id));
  const projectRole = new Map(bank.projects().flatMap((p) => (p.role ? [[p.id, p.role] as const] : [])));
  const roleOf = (claim: v2.Claim): string | undefined => {
    const links = claim.links ?? [];
    return links.find((id) => roleIds.has(id)) ?? links.map((id) => projectRole.get(id)).find((id) => id !== undefined);
  };

  const claims = bank.eligibleClaims().map((claim) => ({
    id: claim.id,
    statement: claim.statement,
    wording: claim.wording ?? [],
    role: roleOf(claim),
  }));
  const used = new Set(claims.map((c) => c.role));
  const roles = bank
    .roles()
    .filter((r) => used.has(r.id))
    .map((r) => ({ id: r.id, employer: r.employer, title: r.title, start: r.start, end: r.end }));
  return { claims, roles };
}

export function loadGapBank(dir: string = bankDir()): GapBank {
  const selected = readVersionedBank(dir);
  if (selected.format === v3.FORMAT) return evaluationBank(selected.bank, "", "");
  return toGapBank(selected.bank);
}

/** The bank as the model reads it: one line per Role, one per Claim. */
export function renderBank(bank: GapBank): string {
  if (bank.facts) return [
    ...bank.facts.map(f => "[" + f.label + "] " + JSON.stringify(f.external)),
  ].join("\n");
  const roles = bank.roles.map((r) => `[${r.id}] ${r.title} at ${r.employer}, ${r.start} to ${r.end}`);
  const claims = bank.claims.map((c) => {
    const parts = [`[${c.id}] ${c.statement}`];
    if (c.wording.length) parts.push(`wording: ${c.wording.join(" / ")}`);
    if (c.role) parts.push(`role: ${c.role}`);
    return parts.join(" | ");
  });
  return `<roles>\n${roles.join("\n")}\n</roles>\n\n<claims>\n${claims.join("\n")}\n</claims>`;
}

/** The text the page shows next to a cited Claim: its first wording, else its statement. */
export function evidenceText(claim: GapClaim): string {
  return claim.wording[0] ?? claim.statement;
}

type Fact = {
  policy: unknown;
  label: string;
  citation: v3.Citation;
  restricted: boolean;
  sources: string[];
  external: { group: string; kind: string; field: string; value: string | string[]; routes: { name: string; status: string; paths: string[][] }[]; [key: string]: unknown };
};

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function reviewFor(bank: v3.Snapshot, posting: string, model: string) {
  return v3.candidates(bank, { audience: "Anthropic · " + model, purpose: "Evaluate this job posting once" }, posting);
}

export function evaluationBank(bank: v3.Snapshot, posting: string, model: string, allowed: v3.PermissionRequest[] = []): GapBank {
  const values = v3.permitted(bank, reviewFor(bank, posting, model), allowed);
  // Only opaque labels leave the process. Do not expose local IDs or collection keys.
  const groups = new Map<string, string>();
  function group(id: string) {
    if (!groups.has(id)) groups.set(id, "G" + (groups.size + 1));
    return groups.get(id)!;
  }
  for (const f of values) group(f.citation.id);
  const facts = values.map(({ citation, kind, path, value, context, sources, validity, restricted }, i) => {
    const { id } = citation;
    const field = path.replace(/^(usage|languages|education|credentials)\.([^.]+)/, (_, k, key) => k + "." + group(id + "." + key));
    const links = bank.knowledge.linksFrom(id).filter(l => groups.has(l.to) && !l.field.startsWith("usage.") && !l.field.startsWith("field_sources.") &&
      bank.knowledge.cite({ id, path: l.field }).disclosure === "public").map(l => [l.field, group(l.to)]);
    const routes = Object.entries(context).flatMap(([name, dimension]) => {
      const paths = dimension.paths.filter(route => route.every(l => groups.has(l.to) &&
        bank.knowledge.cite({ id: l.from, path: l.field }).disclosure === "public"));
      return paths.length ? [{ name, status: dimension.status, paths: paths.map(route => route.map(l => group(l.to))) }] : [];
    });
    return { label: "E" + (i + 1), citation, sources, restricted, policy: bank.knowledge.cite({ id, path }).disclosure,
      external: { group: group(id), kind, field, value, validity, restricted, links, routes } };
  });
  return { claims: [], roles: [], facts, snapshot: () => bank };
}
