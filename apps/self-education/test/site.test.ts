import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSite } from "../src/site/build.ts";
import { tempStore } from "./helpers.ts";

/** Reads back the JSON the page embeds. */
function embedded(html: string) {
  const m = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  expect(m).not.toBeNull();
  return JSON.parse(m![1]!);
}

describe("buildSite", () => {
  it("writes a self-contained index.html with the items embedded", () => {
    const store = tempStore();
    store.save({ id: "rust-book", type: "book", title: "The Rust Book", added: "2026-01-01", file: "books/rust.pdf", priority: "next", tags: ["rust"] });
    store.save({ id: "post", type: "link", title: "A post", added: "2026-01-02", url: "https://example.com/p", status: "started" });
    const out = join(store.root, "site");
    const { path, count } = buildSite(store, out);
    expect(path).toBe(join(out, "index.html"));
    expect(count).toBe(2);

    const html = readFileSync(path, "utf8");
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)=["']https?:/);
    const data = embedded(html);
    // started first, then on-shelf
    expect(data.items.map((i: { id: string }) => i.id)).toEqual(["post", "rust-book"]);
    expect(data.items[0].href).toBe("https://example.com/p");
    expect(data.items[1].href).toBe("../books/rust.pdf");
    expect(data.nextUp).toEqual(["rust-book"]);
    expect(data.stats).toMatchObject({ total: 2, started: 1 });
  });

  it("escapes markup in titles so it cannot close the script element", () => {
    const store = tempStore();
    store.save({ id: "evil", type: "link", title: "</script><script>alert(1)</script>", added: "2026-01-01", summary: "<img src=x onerror=alert(1)>" });
    const html = readFileSync(buildSite(store, join(store.root, "site")).path, "utf8");
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html.match(/<script/g)).toHaveLength(2);
    expect(embedded(html).items[0].title).toBe("</script><script>alert(1)</script>");
  });

  it("only links http(s) urls", () => {
    const store = tempStore();
    store.save({ id: "js", type: "link", title: "js", added: "2026-01-01", url: "javascript:alert(1)" });
    const html = readFileSync(buildSite(store, join(store.root, "site")).path, "utf8");
    expect(embedded(html).items[0].href).toBeNull();
  });

  it("handles an empty library", () => {
    const store = tempStore();
    const out = join(store.root, "nested", "site");
    const { path, count } = buildSite(store, out);
    expect(count).toBe(0);
    expect(existsSync(path)).toBe(true);
    const data = embedded(readFileSync(path, "utf8"));
    expect(data.items).toEqual([]);
    expect(data.nextUp).toEqual([]);
  });
});
