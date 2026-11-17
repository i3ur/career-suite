import { join } from "node:path";
import { resolveDataRoot, v2 } from "@career/core";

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
  claims: GapClaim[];
  roles: GapRole[];
};

/** The bank folder: BANK_PATH if set, else bank/ in the data folder (CAREER_DATA or .career-data). */
export function bankDir(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.BANK_PATH?.trim();
  return explicit || join(resolveDataRoot({ env }), "bank");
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
  return toGapBank(v2.readBankV2(dir));
}

/** The bank as the model reads it: one line per Role, one per Claim. */
export function renderBank(bank: GapBank): string {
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
