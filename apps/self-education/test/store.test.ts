import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { ItemError, localDate, parseItem, slugify } from "../src/core/store.ts";
import { tempStore } from "./helpers.ts";

const frontmatter = (text: string) => parse(/^---\n([\s\S]*?)\n---/.exec(text)![1]!);

describe("Store.save", () => {
  it("writes library/<type>/<id>.md with only non-default fields plus the always-written ones", () => {
    const store = tempStore();
    const saved = store.save({ id: "sicp", type: "book", title: "SICP", added: "2026-03-01", tags: ["lisp"] });
    expect(saved.path).toBe(join("library", "book", "sicp.md"));
    const text = readFileSync(join(store.root, saved.path), "utf8");
    expect(frontmatter(text)).toEqual({
      id: "sicp",
      type: "book",
      title: "SICP",
      added: "2026-03-01",
      status: "on-shelf",
      priority: "someday",
      tags: ["lisp"],
    });
  });

  it("round-trips meta and notes through parseItem", () => {
    const store = tempStore();
    const notes = "## Takeaways\n\n- one\n- two";
    const saved = store.save(
      {
        id: "talk",
        type: "video",
        title: "A talk: with colons",
        url: "https://youtube.com/watch?v=x",
        status: "done",
        priority: "today",
        added: "2026-01-01",
        started: "2026-01-02",
        finished: "2026-01-03",
        related: ["sicp"],
      },
      notes,
    );
    const parsed = parseItem(readFileSync(join(store.root, saved.path), "utf8"), saved.path);
    expect(parsed.meta).toEqual(saved.meta);
    expect(parsed.notes).toBe(notes);
    expect(parsed.notes).toBe(saved.notes);
  });

  it("round-trips an item with no notes", () => {
    const store = tempStore();
    const saved = store.save({ id: "x", type: "link", title: "X", added: "2026-01-01" });
    const parsed = parseItem(readFileSync(join(store.root, saved.path), "utf8"), saved.path);
    expect(parsed.meta).toEqual(saved.meta);
    expect(parsed.notes).toBe("");
  });
});

describe("Store.loadAll", () => {
  it("collects invalid files as errors and keeps valid ones", () => {
    const store = tempStore();
    store.save({ id: "good", type: "book", title: "Good", added: "2026-01-01" });
    const dir = join(store.root, "library", "book");
    writeFileSync(join(dir, "no-frontmatter.md"), "just text\n");
    writeFileSync(join(dir, "bad-status.md"), "---\nid: bad-status\ntype: book\ntitle: B\nadded: 2026-01-01\nstatus: reading\n---\n");
    writeFileSync(join(dir, "broken-yaml.md"), "---\nid: [unclosed\n---\n");
    writeFileSync(join(dir, "ignored.txt"), "not markdown");

    const { items, errors } = store.loadAll();
    expect(items.map((i) => i.meta.id)).toEqual(["good"]);
    expect(errors).toHaveLength(3);
    for (const e of errors) expect(e).toBeInstanceOf(ItemError);
    expect(errors.map((e) => e.message).join("\n")).toMatch(/bad-status\.md[\s\S]*status/);
  });

  it("flags an item whose type does not match its folder", () => {
    const store = tempStore();
    mkdirSync(join(store.root, "library", "video"), { recursive: true });
    writeFileSync(
      join(store.root, "library", "video", "misplaced.md"),
      "---\nid: misplaced\ntype: book\ntitle: M\nadded: 2026-01-01\n---\n",
    );
    const { items, errors } = store.loadAll();
    expect(items).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toMatch(/does not match folder "video"/);
  });

  it("returns nothing for an empty root", () => {
    expect(tempStore().loadAll()).toEqual({ items: [], errors: [] });
  });
});

describe("slugify", () => {
  it.each([
    ["100 C# Interview Questions", "100-csharp-interview-questions"],
    [".NET", "dotnet"],
    ["", "item"],
    ["!!!", "item"],
    ["Café  Déjà vu", "cafe-deja-vu"],
  ])("%j → %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("caps length at 80 without a trailing dash", () => {
    const slug = slugify("word ".repeat(40));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug).not.toMatch(/-$/);
  });
});

describe("Store.uniqueId", () => {
  it("appends -2, -3 on collision", () => {
    const store = tempStore();
    expect(store.uniqueId("Clean Code")).toBe("clean-code");
    store.save({ id: "clean-code", type: "book", title: "Clean Code", added: "2026-01-01" });
    expect(store.uniqueId("Clean Code")).toBe("clean-code-2");
    store.save({ id: "clean-code-2", type: "video", title: "Clean Code", added: "2026-01-01" });
    expect(store.uniqueId("Clean Code")).toBe("clean-code-3");
    expect(existsSync(join(store.root, "library", "video", "clean-code-2.md"))).toBe(true);
  });
});

describe("localDate", () => {
  it("formats the local calendar date, not the UTC one", () => {
    expect(localDate(new Date(2026, 0, 1, 0, 30))).toBe("2026-01-01");
    expect(localDate(new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31");
  });
});
