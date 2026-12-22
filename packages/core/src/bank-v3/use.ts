import type { readBankV3 } from "./bank.ts";
import { factPaths } from "./knowledge.ts";
import { folders } from "./schemas.ts";

export type Snapshot = ReturnType<typeof readBankV3>;

/** The person's identity. It prints on a CV and never goes to a model. */
export const personal = (id: string, path: string) => id === "PERSON" && /^(name|contacts|profiles|body)(\.|$)/.test(path);

function strings(value: unknown): string[] {
  return typeof value === "string" ? [value] : Array.isArray(value) ? value.filter(v => typeof v === "string") : [];
}

/** Finds the person's identity or a bank ID in text that goes to or comes from a model. */
export function identifies(bank: Snapshot) {
  const ids = bank.entities.map(e => e.frontmatter.id);
  const words = bank.entities.filter(e => e.frontmatter.kind === "person").flatMap(entity => factPaths(entity)
    .filter(path => path === "name" || /^(contacts\.[^.]+\.value|profiles\.[^.]+\.url)$/.test(path))
    .flatMap(path => strings(bank.knowledge.cite({ id: entity.frontmatter.id, path }).value)))
    .map(value => value.toLowerCase().replace(/\s+/g, " ").trim()).filter(value => value.length >= 4);
  return (value: string) => {
    const plain = value.toLowerCase().replace(/\s+/g, " ");
    return words.some(word => plain.includes(word)) || ids.some(id => value.includes(id));
  };
}

/** Every current fact, without Sources, links and the person's identity. */
export function usableFacts(bank: Snapshot) {
  return bank.entities.flatMap(entity => {
    const { id, kind } = entity.frontmatter;
    if (kind === "source" || bank.knowledge.cite({ id }).validity === "inactive") return [];
    const links = new Set(bank.knowledge.linksFrom(id).map(link => link.field));
    return factPaths(entity).flatMap(path => {
      if (personal(id, path) || links.has(path)) return [];
      const { value, context, sources, validity } = bank.knowledge.cite({ id, path });
      if (typeof value !== "string" && !Array.isArray(value)) return [];
      const citation = path === "body" && folders[kind].startsWith("claims/") ? { id } : { id, path };
      return [{ citation, kind, path, value: value as string | string[], context, sources, validity }];
    });
  });
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu) ?? [];
const COMMON = new Set(["a", "an", "the", "of", "on", "in", "to", "or", "is", "are", "with", "and", "for", "you", "at", "as", "by"]);

/** The records that share a word with the query, and the records related to them. */
export function relatedTo(bank: Snapshot, query: string) {
  const wanted = new Set(words(query).filter(word => !COMMON.has(word)));
  const found = new Set(usableFacts(bank).filter(f => words(String(f.value)).some(word => wanted.has(word))).map(f => f.citation.id));
  for (const id of [...found]) for (const related of bank.knowledge.relatedExperience(id)) found.add(related.id);
  return found;
}
