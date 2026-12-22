import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { v3 } from "@career/core";
import { GapError } from "@career/gap-checker";
import { citationKey, digest, keyCitation } from "./store.ts";

type Value = string | string[];
type Bank = v3.Snapshot;
/** The person's identity prints in the header. It never goes to a model. */
export const personal = (id: string, path: string) => id === "PERSON" && /^(name|contacts|profiles|body)(\.|$)/.test(path);

function sourceProof(bank: Bank, id: string) {
  const { frontmatter, body } = v3.unstamped(bank.knowledge.get(id)) as { frontmatter: Record<string, unknown>; body: string };
  const { disclosure: _disclosure, ...content } = frontmatter;
  const locator = typeof content.locator === "string" ? content.locator : undefined;
  const attachment = locator?.startsWith("attachments/") && !locator.split("/").includes("..") ? join(bank.dir, locator) : undefined;
  const bytes = attachment && existsSync(attachment) ? createHash("sha256").update(readFileSync(attachment)).digest("hex") : undefined;
  return { id, digest: digest({ content, body }), ...(attachment && { attachmentDigest: bytes ?? "missing" }) };
}

/** The same field and interpretation are used for placement, review and history. */
export function evidence(bank: Bank, citation: v3.Citation) {
  const entity = bank.knowledge.get(citation.id);
  const path = citation.path ?? "body";
  // Sources are raw notes. They prove a fact and never print. A link is not a fact.
  if (entity.frontmatter.kind === "source" || !v3.factPaths(entity).includes(path) ||
      bank.knowledge.linksFrom(citation.id).some(link => link.field === path)) return undefined;
  const fact = bank.knowledge.cite({ id: citation.id, path });
  const value = fact.value as unknown;
  if (fact.validity === "inactive" || typeof value !== "string" && !Array.isArray(value)) return undefined;
  return {
    citation: path === "body" && v3.folders[entity.frontmatter.kind].startsWith("claims/") ? { id: citation.id } : { id: citation.id, path },
    path, kind: entity.frontmatter.kind, value: value as Value,
    context: fact.context, when: fact.when, attribution: fact.attribution, validity: fact.validity,
    sources: fact.sources.map(id => sourceProof(bank, id)),
  };
}
export type Fact = NonNullable<ReturnType<typeof evidence>>;

export function catalog(bank: Bank) {
  return new Map(bank.entities.flatMap(entity => {
    const id = entity.frontmatter.id;
    return v3.factPaths(entity).flatMap(path => {
      const fact = evidence(bank, { id, path });
      return fact ? [[citationKey(fact.citation), fact] as const] : [];
    });
  }));
}

function relatedFields(bank: Bank, fact: Fact) {
  const id = fact.citation.id;
  const { frontmatter } = bank.knowledge.get(id);
  const paths = v3.factPaths(bank.knowledge.get(id));
  const entry = fact.path.match(/^usage\.[^.]+\./)?.[0];
  const own = paths.filter(path => path.startsWith("attribution.") || path.startsWith("when.") ||
    path === "when" || path.startsWith("valid_") || (entry && path.startsWith(entry + "when")));
  const roles = fact.context.role.ids.flatMap(role => v3.factPaths(bank.knowledge.get(role))
    .filter(path => path === "when" || path.startsWith("when.") || path === "title" || path === "employer")
    .map(path => ({ id: role, path })));
  const limitations = frontmatter.kind === "skill" ? [{ id, path: "limitations" }] :
    bank.knowledge.linksFrom(id).filter(link => link.field === "skills").map(link => ({ id: link.to, path: "limitations" }));
  return [...own.map(path => ({ id, path })), ...roles, ...limitations.filter(c => {
    const e = bank.knowledge.get(c.id);
    return e.frontmatter.kind === "skill" && e.frontmatter.limitations;
  })];
}

/** Canonical support includes changes to relevant context and attribution. */
export function support(bank: Bank, facts: Fact[]) {
  return facts.map(fact => ({
    ...fact,
    related: relatedFields(bank, fact).map(c => {
      const { value, sources } = bank.knowledge.cite(c);
      return { citation: c, value, sources: sources.map(id => sourceProof(bank, id)) };
    }),
    routes: Object.values(fact.context).flatMap(context => context.paths.flat()),
  }));
}

export function exactFacts(bank: Bank, citations: v3.Citation[]) {
  return citations.map(c => {
    let fact: Fact | undefined;
    try { fact = evidence(bank, c); } catch { /* Missing records and fields require new support. */ }
    if (!fact) throw new GapError("Evidence is missing or no longer applicable: " + citationKey(c), 409);
    return fact;
  });
}

function strings(value: unknown): string[] {
  return typeof value === "string" ? [value] : Array.isArray(value) ? value.filter(v => typeof v === "string") : [];
}

/** Finds the person's identity or a bank ID in text that goes to or comes from a model. */
export function identifies(bank: Bank) {
  const ids = bank.entities.map(e => e.frontmatter.id);
  const words = bank.entities.filter(e => e.frontmatter.kind === "person").flatMap(entity => v3.factPaths(entity)
    .filter(path => path === "name" || /^(contacts\.[^.]+\.value|profiles\.[^.]+\.url)$/.test(path))
    .flatMap(path => strings(bank.knowledge.cite({ id: entity.frontmatter.id, path }).value)))
    .map(value => value.toLowerCase().replace(/\s+/g, " ").trim()).filter(value => value.length >= 4);
  return (value: string) => {
    const plain = value.toLowerCase().replace(/\s+/g, " ");
    return words.some(word => plain.includes(word)) || ids.some(id => value.includes(id));
  };
}

/** Projections for providers carry temporary labels, never the person's identity. */
export function modelEvidence(bank: Bank, facts: Fact[], summary = false) {
  const identity = identifies(bank);
  const release = ({ id, path }: v3.Citation): Value | undefined => {
    if (personal(id, path ?? "body")) return undefined;
    const value = strings(bank.knowledge.cite({ id, path: path ?? "body" }).value);
    if (!value.length || identity(value.join(" "))) return undefined;
    return bank.knowledge.cite({ id, path: path ?? "body" }).value as Value;
  };
  const rows = facts.flatMap(fact => {
    const value = release(fact.citation);
    if (value === undefined) return [];
    const related = relatedFields(bank, fact);
    const context = (summary ? related.filter(c => c.id === fact.citation.id && c.path?.startsWith("attribution.")) : related).flatMap(c => {
      const detail = release(c);
      return detail === undefined ? [] : [{ field: c.path?.replace(/^usage\.[^.]+\./, "usage.entry."), value: detail }];
    });
    const field = fact.path.replace(/^(usage|education|credentials|languages)\.[^.]+\./, "$1.entry.");
    return [{ key: citationKey(fact.citation), record: fact, fact: { kind: fact.kind, field, value, validity: fact.validity, context } }];
  });
  const groups = new Map([...new Set(rows.map(({ record }) => record.citation.id))].map((id, i) => [id, "G" + (i + 1)]));
  const transit = new Map(groups);
  const label = (id: string) => {
    if (!transit.has(id)) transit.set(id, "G" + (transit.size + 1));
    return transit.get(id)!;
  };
  // A route shows how two facts in the same call connect, through labels only.
  const routes = (context: Fact["context"]) => Object.entries(context).flatMap(([name, { status, paths }]) => {
    const known = paths.filter(route => groups.has(route.at(-1)!.to)).map(route => route.map(link => label(link.to)));
    return known.length ? [{ name, status, paths: known }] : [];
  });
  return rows.map(({ key, record, fact }) => ({ key, fact: { ...fact, group: groups.get(record.citation.id), routes: routes(record.context) } }));
}

export function resolves(bank: Bank, keys: string[]) {
  return exactFacts(bank, keys.map(keyCitation));
}

export function supportDigest(bank: Bank, facts: Fact[]) {
  return digest(support(bank, facts));
}
