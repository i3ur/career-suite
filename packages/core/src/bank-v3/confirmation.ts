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
  if ("sources" in content) {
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

export function checkConfirmation(entity: Entity): void {
  const f = entity.frontmatter;
  if (f.kind !== "source") {
    const requireLinks = (path: string, required: string[], actual: string[]) => {
      for (const id of required) if (!actual.includes(id)) throw new Error(`${path}: missing Source ${id}`);
    };
    requireLinks("sources", f.confirmed_sources, f.sources);
    for (const [path, ids] of Object.entries(f.field_sources ?? {})) {
      requireLinks(`field_sources.${path}`, ids, f.sources);
    }
    for (const [path, ids] of Object.entries(f.confirmed_field_sources ?? {})) {
      requireLinks(`confirmed_field_sources.${path}`, ids, f.confirmed_sources);
      requireLinks(`field_sources.${path}`, ids, f.field_sources?.[path] ?? []);
    }
  }
  if (confirmationHash(entity) !== f.confirmation_hash) throw new Error("confirmation_hash: content changed since confirmation");
}
