import { rmSync } from "node:fs";
import { join } from "node:path";
import { ItemSchema, type Item, type ItemInput, type Status } from "./schema.ts";
import { ItemError, Store, today } from "./store.ts";

/** Applies a partial change to an item, keeping started/finished dates in step with status. */
export function updateItem(store: Store, id: string, patch: Partial<ItemInput>, notes?: string): Item {
  const item = store.get(id);
  if (!item) throw new ItemError(`no item with id "${id}"`);
  const next: ItemInput = { ...item.meta, ...patch };
  if (patch.status) Object.assign(next, statusDates(item.meta.status, patch.status, next));

  const parsed = ItemSchema.safeParse(next);
  if (!parsed.success) {
    throw new ItemError(parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "));
  }
  const meta = parsed.data;
  const saved = store.save(meta, notes ?? item.notes);
  // A type change moves the file to another folder.
  if (saved.path !== item.path) rmSync(join(store.root, item.path));
  return saved;
}

function statusDates(from: Status, to: Status, meta: ItemInput): Partial<ItemInput> {
  if (from === to) return {};
  const d = today();
  if (to === "started") return { started: meta.started ?? d, finished: null };
  if (to === "done" || to === "dropped") return { finished: meta.finished ?? d };
  return { started: null, finished: null }; // back on the shelf
}
