import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import type { readBankV3 } from "./bank.ts";
import type { IntendedUse, PermissionRequest } from "./disclosure.ts";
import { factPaths } from "./knowledge.ts";
import { folders } from "./schemas.ts";
import { hash } from "./transaction.ts";
import type { Context } from "./context.ts";

export type Snapshot = ReturnType<typeof readBankV3>;
export type Choice = PermissionRequest & { suggested: boolean };
export type PermissionReview = { token: string; choices: Choice[] };
export type Selection = { token: string; indices: number[] };

/** Project only public context paths, using the consumer's temporary labels. */
export function disclosedRoutes(bank: Snapshot, context: Context, label: (id: string) => string | undefined,
  transitLabel: (id: string) => string | undefined = label) {
  return Object.entries(context).flatMap(([name, dimension]) => {
    const paths = dimension.paths.flatMap(route => {
      if (!route.every(l => bank.knowledge.cite({ id: l.from, path: l.field }).disclosure === "public")) return [];
      if (!label(route.at(-1)!.to)) return [];
      const labels = route.map((link, index) => index === route.length - 1 ? label(link.to) : transitLabel(link.to));
      return labels.every(l => l !== undefined) ? [labels as string[]] : [];
    });
    return paths.length ? [{ name, status: dimension.status, paths }] : [];
  });
}

const pending = new Map<string, { digest: string; expires: number }>();
function binding(value: unknown) {
  return hash(JSON.stringify(value));
}

/** Review tokens carry no consent. Consume one once, against a fresh snapshot. */
export function permissionReview(choices: Choice[], scope: unknown): PermissionReview {
  for (const [key, entry] of pending) if (entry.expires <= Date.now()) pending.delete(key);
  const token = randomUUID();
  if (pending.size >= 256) pending.delete(pending.keys().next().value!);
  if (choices.length) pending.set(token, { digest: binding([scope, choices]), expires: Date.now() + 600000 });
  return { token, choices };
}

export function consume(choices: Choice[], scope: unknown, selection?: Selection) {
  if (!selection) return [];
  const entry = pending.get(selection.token);
  pending.delete(selection.token);
  if (!entry || entry.expires <= Date.now() || entry.digest !== binding([scope, choices]) ||
    !Array.isArray(selection.indices) || selection.indices.some(i => !Number.isInteger(i) || !choices[i]))
    throw new Error("Permission review expired or changed. Review again.");
  return selection.indices.map(i => choices[i]!);
}

export async function promptSelection(review: PermissionReview): Promise<Selection | undefined> {
  if (!review.choices.length || !process.stdin.isTTY) return;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    review.choices.forEach((c, i) => console.error(i + 1, c.suggested ? "Suggested" : "", c.audience, c.purpose,
      c.citation.id, c.citation.path, JSON.stringify(c.value), c.instructions));
    const input = await rl.question("Allow once. Enter item numbers separated by spaces, or Enter for public only. ");
    if (input.trim()) return { token: review.token, indices: input.trim().split(/\s+/).map(n => Number(n) - 1) };
  } finally { rl.close(); }
}

export function candidates(bank: Snapshot, use: IntendedUse, query: string) {
  const { knowledge } = bank;
  const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu));
  for (const word of ["a", "an", "the", "of", "on", "in", "to", "or", "is", "are", "with", "and", "for", "you", "at", "as", "by"]) words.delete(word);
  const suggested = new Set<string>();
  const choices: Choice[] = [];
  const fields = bank.entities.flatMap(entity => {
    const { id, kind } = entity.frontmatter;
    if (kind === "source" || knowledge.cite({ id }).validity === "inactive") return [];
    return factPaths(entity).flatMap(path => {
      if (kind === "person" && /^(name|contacts|profiles|body)(\.|$)/.test(path)) return [];
      const review = knowledge.checkDisclosure({ id, path }, use);
      if (review.status === "denied") return [];
      const value = review.status === "allowed" ? review.value : review.request.value;
      if (String(value).toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu)?.some(w => words.has(w))) suggested.add(id);
      if (review.status === "requires-permission") choices.push({ ...review.request, suggested: false });
      return [{ id, kind, path, review }];
    });
  });
  for (const id of [...suggested]) for (const related of knowledge.relatedExperience(id)) suggested.add(related.id);
  for (const choice of choices) choice.suggested = suggested.has(choice.citation.id);
  choices.sort((a,b) => Number(b.suggested) - Number(a.suggested));
  return { fields, choices, suggested, use };
}

/** Internal evidence index. Only the released values may be used in external prose. */
export function permitted(bank: Snapshot, input: ReturnType<typeof candidates>, allowed: PermissionRequest[]) {
  const protectedNames = bank.entities.flatMap(entity => {
    const { id } = entity.frontmatter;
    return factPaths(entity).flatMap(path => {
      if (!/(^|\.)(customer|employer|organisation|name|url|value|issuer)$/.test(path)) return [];
      const field = bank.knowledge.cite({ id, path });
      if (field.disclosure === "public" || allowed.some(c => c.citation.id === id && c.citation.path === path && c.confirmationHash === field.confirmationHash)) return [];
      return typeof field.value === "string" && field.value.length >= 3 ? [field.value.toLowerCase()] : [];
    });
  });
  return input.fields.flatMap(({ id, kind, path, review }) => {
    const restricted = review.status === "requires-permission";
    const permission = allowed.find(c => c.citation.id === id && c.citation.path === path);
    const value = bank.knowledge.releaseField({ id, path }, input.use, permission);
    if (value === undefined || protectedNames.some(name => String(value).toLowerCase().includes(name))) return [];
    const citation = path === "body" && folders[kind].startsWith("claims/") ? { id } : { id, path };
    const { context, sources, validity } = bank.knowledge.cite({ id, path });
    return [{ citation, kind, path, value, context, sources, validity, restricted }];
  });
}
