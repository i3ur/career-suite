import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { Item, ItemInput } from "../src/core/schema.ts";
import { ItemSchema } from "../src/core/schema.ts";
import { Store } from "../src/core/store.ts";

const roots: string[] = [];

/** A Store rooted in a fresh temp dir, removed after each test. */
export function tempStore(): Store {
  const root = mkdtempSync(join(tmpdir(), "self-education-test-"));
  roots.push(root);
  return new Store(root);
}

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** An in-memory item for query/stats tests. */
export function item(input: Partial<ItemInput> & { id: string }): Item {
  const meta = ItemSchema.parse({ type: "link", title: input.id, added: "2026-01-01", ...input });
  return { meta, notes: "", path: `library/${meta.type}/${meta.id}.md` };
}
