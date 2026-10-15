import { describe, expect, it } from "vitest";
import { filterItems, nextUp, sortItems } from "../src/core/query.ts";
import { item } from "./helpers.ts";

const ids = (items: { meta: { id: string } }[]) => items.map((i) => i.meta.id);

const items = [
  item({ id: "sicp", type: "book", title: "SICP", author: "Abelson", status: "started", priority: "next", tags: ["lisp", "cs"] }),
  item({ id: "rust-talk", type: "video", title: "Rust talk", status: "on-shelf", priority: "today", tags: ["rust"] }),
  item({ id: "old-pod", type: "podcast", title: "Old pod", status: "done", priority: "someday", tags: ["cs"], summary: "About compilers" }),
  item({ id: "meh", type: "link", title: "Meh", status: "dropped", priority: "note" }),
];

describe("filterItems", () => {
  it("filters by status, priority and type", () => {
    expect(ids(filterItems(items, { status: ["started", "done"] }))).toEqual(["sicp", "old-pod"]);
    expect(ids(filterItems(items, { priority: ["today"] }))).toEqual(["rust-talk"]);
    expect(ids(filterItems(items, { type: ["video", "link"] }))).toEqual(["rust-talk", "meh"]);
  });

  it("requires every tag", () => {
    expect(ids(filterItems(items, { tag: ["cs"] }))).toEqual(["sicp", "old-pod"]);
    expect(ids(filterItems(items, { tag: ["cs", "lisp"] }))).toEqual(["sicp"]);
  });

  it("matches text case-insensitively in title, author, summary, id and tags", () => {
    expect(ids(filterItems(items, { text: "RUST" }))).toEqual(["rust-talk"]);
    expect(ids(filterItems(items, { text: "abelson" }))).toEqual(["sicp"]);
    expect(ids(filterItems(items, { text: "compilers" }))).toEqual(["old-pod"]);
    expect(ids(filterItems(items, { text: "lisp" }))).toEqual(["sicp"]);
  });

  it("returns everything for an empty filter", () => {
    expect(filterItems(items, {})).toHaveLength(items.length);
  });
});

describe("sortItems", () => {
  it("orders by status, then priority, then oldest first", () => {
    const list = [
      item({ id: "dropped", status: "dropped", priority: "today" }),
      item({ id: "done", status: "done", priority: "today" }),
      item({ id: "shelf-note", status: "on-shelf", priority: "note" }),
      item({ id: "shelf-next-new", status: "on-shelf", priority: "next", added: "2026-05-01" }),
      item({ id: "shelf-next-old", status: "on-shelf", priority: "next", added: "2025-05-01" }),
      item({ id: "shelf-someday", status: "on-shelf", priority: "someday" }),
      item({ id: "shelf-today", status: "on-shelf", priority: "today" }),
      item({ id: "started-someday", status: "started", priority: "someday" }),
    ];
    expect(ids(sortItems(list))).toEqual([
      "started-someday",
      "shelf-today",
      "shelf-next-old",
      "shelf-next-new",
      "shelf-someday",
      "shelf-note",
      "done",
      "dropped",
    ]);
  });

  it("does not mutate the input", () => {
    const list = [item({ id: "b", status: "done" }), item({ id: "a", status: "started" })];
    sortItems(list);
    expect(ids(list)).toEqual(["b", "a"]);
  });
});

describe("nextUp", () => {
  it("returns only open today/next items, today first", () => {
    const list = [
      item({ id: "started-next", status: "started", priority: "next" }),
      item({ id: "shelf-today", status: "on-shelf", priority: "today" }),
      item({ id: "shelf-next", status: "on-shelf", priority: "next" }),
      item({ id: "started-today", status: "started", priority: "today" }),
      item({ id: "done-today", status: "done", priority: "today" }),
      item({ id: "dropped-next", status: "dropped", priority: "next" }),
      item({ id: "shelf-someday", status: "on-shelf", priority: "someday" }),
    ];
    expect(ids(nextUp(list))).toEqual(["started-today", "shelf-today", "started-next", "shelf-next"]);
  });

  it("respects the limit", () => {
    const list = Array.from({ length: 8 }, (_, n) => item({ id: `i${n}`, priority: "today" }));
    expect(nextUp(list)).toHaveLength(5);
    expect(nextUp(list, 2)).toHaveLength(2);
  });
});
