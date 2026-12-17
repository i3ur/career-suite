import { createHash } from "node:crypto";
import type { Entity } from "./schemas.ts";

export function normalizeBody(body: string): string {
  return body.replace(/\r\n?/g, "\n").replace(/^\n+|\n+$/g, "");
}

// Sort maps recursively. Only the evidence baseline is a set. Other arrays retain order.
export function sortedMaps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedMaps);
  if (!value || typeof value !== "object") return value;
  const fields = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(fields).sort().map(key => [key, sortedMaps(fields[key])]));
}

export function confirmationHash({ frontmatter, body }: Entity): string {
  const { confirmed_at, confirmation_hash, ...content } = frontmatter;
  return contentHash(content, body);
}

type Content = {
  id: string,
  sources?: string[], field_sources?: Record<string, string[]>,
  confirmed_sources?: string[], confirmed_field_sources?: Record<string, string[]>,
};

function contentHash(content: Content, body: string): string {
  if (content.confirmed_sources) {
    const { sources, field_sources, confirmed_sources, confirmed_field_sources, ...facts } = content;
    const baseline = {
      ...facts, confirmed_sources: confirmed_sources.toSorted(),
      confirmed_field_sources: confirmed_field_sources && Object.fromEntries(
        Object.entries(confirmed_field_sources).map(([path, ids]) => [path, ids.toSorted()]),
      ),
    };
    return digest(baseline, body);
  }
  return digest(content, body);
}

function digest(frontmatter: object, body: string): string {
  const json = JSON.stringify(sortedMaps({ frontmatter, body: normalizeBody(body) }));
  return "v1:" + createHash("sha256").update(json).digest("hex");
}

// The reader and the proposal planner must agree on inherited evidence.
function missingSupport(f: Content): string | undefined {
  if (!f.confirmed_sources) return;
  const missing = (required: string[], actual: string[] = []) => required.find(id => !actual.includes(id));
  const source = missing(f.confirmed_sources, f.sources);
  if (source) return `sources: missing Source ${source}`;
  for (const [path, ids] of Object.entries(f.field_sources ?? {})) {
    const inherited = nearest(f.confirmed_field_sources, path) ?? f.confirmed_sources;
    const id = missing(ids, f.sources) ?? missing(inherited, ids);
    if (id) return `field_sources.${path}: missing Source ${id}`;
  }
  for (const [path, ids] of Object.entries(f.confirmed_field_sources ?? {})) {
    const invalid = missing(ids, f.confirmed_sources);
    if (invalid) return `confirmed_field_sources.${path}: missing Source ${invalid}`;
    const removed = missing(ids, f.field_sources?.[path]);
    if (removed) return `field_sources.${path}: missing Source ${removed}`;
  }
}

export function checkConfirmation(entity: Entity): void {
  const problem = missingSupport(entity.frontmatter);
  if (problem) throw new Error(problem);
  if (confirmationHash(entity) !== entity.frontmatter.confirmation_hash) {
    throw new Error("confirmation_hash: content changed since confirmation");
  }
}

export function confirmationFields(f: Content, body: string, today: string, old?: Entity["frontmatter"]) {
  if (old && old.kind !== "source") {
    const { confirmed_sources, confirmed_field_sources, confirmation_hash, confirmed_at } = old;
    const baseline = { confirmed_sources, ...(confirmed_field_sources && { confirmed_field_sources }) };
    const candidate = { ...f, ...baseline };
    if (!missingSupport(candidate) && contentHash(candidate, body) === confirmation_hash) {
      return { ...baseline, confirmed_at, confirmation_hash };
    }
  }
  const baseline = {
    ...(f.sources && { confirmed_sources: f.sources }),
    ...(f.field_sources && { confirmed_field_sources: f.field_sources }),
  };
  return { ...baseline, confirmed_at: today, confirmation_hash: contentHash({ ...f, ...baseline }, body) };
}

export function nearest<T>(map: Record<string, T> | undefined, path: string): T | undefined {
  while (map && path) {
    if (Object.hasOwn(map, path)) return map[path];
    const dot = path.lastIndexOf(".");
    if (dot < 0) break;
    path = path.slice(0, dot);
  }
  return undefined;
}
