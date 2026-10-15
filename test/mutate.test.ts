import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { updateItem } from "../src/core/mutate.ts";
import { ItemError, today } from "../src/core/store.ts";
import { tempStore } from "./helpers.ts";

function seeded() {
  const store = tempStore();
  store.save({ id: "sicp", type: "book", title: "SICP", added: "2026-01-01" }, "my notes");
  return store;
}

describe("updateItem", () => {
  it("→ started sets started", () => {
    const store = seeded();
    const it = updateItem(store, "sicp", { status: "started" });
    expect(it.meta.started).toBe(today());
    expect(it.meta.finished).toBeNull();
    expect(store.get("sicp")!.meta.started).toBe(today());
  });

  it.each(["done", "dropped"] as const)("→ %s sets finished", (status) => {
    const store = seeded();
    updateItem(store, "sicp", { status: "started", started: "2026-02-01" });
    const it = updateItem(store, "sicp", { status });
    expect(it.meta.finished).toBe(today());
    expect(it.meta.started).toBe("2026-02-01");
  });

  it("→ on-shelf clears started and finished", () => {
    const store = seeded();
    updateItem(store, "sicp", { status: "done", started: "2026-02-01", finished: "2026-03-01" });
    const it = updateItem(store, "sicp", { status: "on-shelf" });
    expect(it.meta.started).toBeNull();
    expect(it.meta.finished).toBeNull();
  });

  it("keeps notes unless new ones are given", () => {
    const store = seeded();
    expect(updateItem(store, "sicp", { priority: "today" }).notes).toBe("my notes");
    expect(store.get("sicp")!.notes.trim()).toBe("my notes");
    updateItem(store, "sicp", {}, "new notes");
    expect(store.get("sicp")!.notes.trim()).toBe("new notes");
  });

  it("moves the file on type change", () => {
    const store = seeded();
    const it = updateItem(store, "sicp", { type: "course" });
    expect(it.path).toBe(join("library", "course", "sicp.md"));
    expect(existsSync(join(store.root, "library", "book", "sicp.md"))).toBe(false);
    expect(readFileSync(join(store.root, it.path), "utf8")).toContain("my notes");
    expect(store.loadAll()).toMatchObject({ items: [{ meta: { id: "sicp", type: "course" } }], errors: [] });
  });

  it("throws ItemError for an unknown id", () => {
    expect(() => updateItem(seeded(), "nope", { status: "done" })).toThrow(ItemError);
  });
});
