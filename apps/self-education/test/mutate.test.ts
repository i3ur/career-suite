import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renameItem, updateItem } from "../src/core/mutate.ts";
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

describe("renameItem", () => {
  const base = { type: "book" as const, title: "T", added: "2026-01-01" };

  it("renames the file and rewrites related links in other items", () => {
    const store = tempStore();
    store.save({ ...base, id: "long-old-id" }, "notes kept");
    store.save({ ...base, id: "companion", related: ["long-old-id"] });

    const renamed = renameItem(store, "long-old-id", "short");
    expect(renamed.path).toBe("library/book/short.md");
    expect(existsSync(join(store.root, "library/book/long-old-id.md"))).toBe(false);
    expect(store.get("short")?.notes).toBe("notes kept");
    expect(store.get("companion")?.meta.related).toEqual(["short"]);
  });

  it("refuses a taken or invalid id and an unknown item", () => {
    const store = tempStore();
    store.save({ ...base, id: "a" });
    store.save({ ...base, id: "b" });
    expect(() => renameItem(store, "a", "b")).toThrow(/already taken/);
    expect(() => renameItem(store, "a", "Not A Slug")).toThrow(ItemError);
    expect(() => renameItem(store, "nope", "c")).toThrow(/no item/);
    expect(store.get("a")).toBeDefined();
  });
});
