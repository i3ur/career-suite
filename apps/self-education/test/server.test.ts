import { createServer as httpServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/server.ts";
import type { Store } from "../src/core/store.ts";
import { tempStore } from "./helpers.ts";

let store: Store;
let app: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  store = tempStore();
  store.save({ id: "rust-book", type: "book", title: "The Rust Book", added: "2026-01-01", file: "books/rust.pdf", priority: "next", tags: ["rust"] }, "old notes");
  store.save({ id: "post", type: "link", title: "A post", added: "2026-01-02", url: "https://example.com/p", status: "started" });
  app = createApp(store, { fetchTitle: false });
  base = `http://127.0.0.1:${await app.listen(0)}`;
});
afterEach(() => app.close());

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("reads", () => {
  it("health", async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, version: expect.any(String) });
  });

  it("lists items in sortItems order with meta, notes, path", async () => {
    const items = await (await fetch(`${base}/api/items`)).json();
    expect(items.map((i: any) => i.meta.id)).toEqual(["post", "rust-book"]);
    expect(items[1]).toMatchObject({ notes: "old notes", path: "library/book/rust-book.md" });
  });

  it("filters by status, priority, type, tag, q and exact url", async () => {
    const ids = async (qs: string) => (await (await fetch(`${base}/api/items?${qs}`)).json()).map((i: any) => i.meta.id);
    expect(await ids("status=started")).toEqual(["post"]);
    expect(await ids("priority=next")).toEqual(["rust-book"]);
    expect(await ids("type=book")).toEqual(["rust-book"]);
    expect(await ids("tag=rust")).toEqual(["rust-book"]);
    expect(await ids("q=post")).toEqual(["post"]);
    expect(await ids(`url=${encodeURIComponent("https://example.com/p")}`)).toEqual(["post"]);
    expect(await ids(`url=${encodeURIComponent("https://example.com/other")}`)).toEqual([]);
    expect((await fetch(`${base}/api/items?status=bogus`)).status).toBe(400);
  });

  it("matches a stored URL without trailing slash against the browser's normalised one", async () => {
    store.save({ id: "neovim", type: "link", title: "Neovim", url: "https://neovim.io", added: "2026-09-03" });
    const found = await (await fetch(`${base}/api/items?url=${encodeURIComponent("https://neovim.io/")}`)).json();
    expect(found.map((i: any) => i.meta.id)).toEqual(["neovim"]);
    const dup = await fetch(`${base}/api/items`, json("POST", { source: "https://neovim.io/" }));
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ id: "neovim" });
  });

  it("gets one item or 404", async () => {
    const res = await fetch(`${base}/api/items/post`);
    expect((await res.json()).meta.title).toBe("A post");
    const missing = await fetch(`${base}/api/items/nope`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: expect.any(String) });
  });

  it("serves the app page with escaped item text and no data inlined", async () => {
    store.save({ id: "evil", type: "link", title: "<img src=x onerror=alert(1)>", added: "2026-01-03" });
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain("Learning library");
    expect(html).not.toContain("onerror");
  });

  it("serves item files from inside the repo only", async () => {
    mkdirSync(join(store.root, "books"), { recursive: true });
    writeFileSync(join(store.root, "books/rust.pdf"), "%PDF-1.4");
    const ok = await fetch(`${base}/files/rust-book`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    store.save({ id: "sneaky", type: "book", title: "Sneaky", added: "2026-01-01", file: "../outside.pdf" });
    expect((await fetch(`${base}/files/sneaky`)).status).toBe(404);
    expect((await fetch(`${base}/files/post`)).status).toBe(404);
    expect((await fetch(`${base}/etc/passwd`)).status).toBe(404);
  });
});

describe("POST /api/items", () => {
  it("creates an item (201) with given fields", async () => {
    const res = await fetch(`${base}/api/items`, json("POST", { source: "https://example.com/new", title: "New one", priority: "today", tags: ["a", "b"], id: "new-one" }));
    expect(res.status).toBe(201);
    const item = await res.json();
    expect(item.meta).toMatchObject({ id: "new-one", title: "New one", priority: "today", tags: ["a", "b"], type: "link", url: "https://example.com/new", status: "on-shelf" });
    expect(item.path).toBe("library/link/new-one.md");
    expect(store.get("new-one")).toBeDefined();
  });

  it("guesses type and fetches the page title when title is absent", async () => {
    const page = httpServer((_, res) => res.writeHead(200, { "Content-Type": "text/html" }).end("<title>Fetched &amp; ready</title>"));
    await new Promise<void>((ok) => page.listen(0, "127.0.0.1", ok));
    const fetching = createApp(store, { fetchTitle: true });
    const b = `http://127.0.0.1:${await fetching.listen(0)}`;
    try {
      const src = `http://127.0.0.1:${(page.address() as any).port}/x`;
      const res = await fetch(`${b}/api/items`, json("POST", { source: src, type: "video" }));
      expect(res.status).toBe(201);
      expect((await res.json()).meta).toMatchObject({ title: "Fetched & ready", type: "video" });
    } finally {
      await fetching.close();
      page.close();
    }
  });

  it("409 with the existing id for a tracked url", async () => {
    const res = await fetch(`${base}/api/items`, json("POST", { source: "https://example.com/p" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: expect.any(String), id: "post" });
  });

  it("409 for a tracked file", async () => {
    mkdirSync(join(store.root, "books"), { recursive: true });
    writeFileSync(join(store.root, "books/rust.pdf"), "x");
    const res = await fetch(`${base}/api/items`, json("POST", { source: "books/rust.pdf" }));
    expect(res.status).toBe(409);
    expect((await res.json()).id).toBe("rust-book");
  });

  it("400 for invalid input", async () => {
    const bad = async (body: unknown) => (await fetch(`${base}/api/items`, json("POST", body))).status;
    expect(await bad({})).toBe(400);
    expect(await bad({ source: 5 })).toBe(400);
    expect(await bad({ source: "https://" })).toBe(400);
    expect(await bad({ source: "/no/such/file.pdf" })).toBe(400);
    expect(await bad({ source: "https://example.com/z", priority: "urgent" })).toBe(400);
    expect(await bad({ source: "https://example.com/z", type: "movie" })).toBe(400);
    expect(await bad({ source: "https://example.com/z", tags: "a" })).toBe(400);
    expect(await bad({ source: "https://example.com/z", id: "post" })).toBe(400);
    expect(await bad([])).toBe(400);
    const notJson = await fetch(`${base}/api/items`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
    expect(notJson.status).toBe(400);
  });
});

describe("PATCH /api/items/:id", () => {
  it("changes status (with dates), priority, tags, and notes", async () => {
    let res = await fetch(`${base}/api/items/rust-book`, json("PATCH", { status: "started", priority: "today", tags: ["rust", "lang"], notes: "new notes" }));
    expect(res.status).toBe(200);
    const item = await res.json();
    expect(item.meta).toMatchObject({ status: "started", priority: "today", tags: ["rust", "lang"] });
    expect(item.meta.started).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(item.notes).toBe("new notes");
    expect(readFileSync(join(store.root, item.path), "utf8")).toContain("new notes");
  });

  it("notes-only patch keeps metadata; meta-only patch keeps notes", async () => {
    await fetch(`${base}/api/items/rust-book`, json("PATCH", { notes: "n2" }));
    expect(store.get("rust-book")!.meta.priority).toBe("next");
    await fetch(`${base}/api/items/rust-book`, json("PATCH", { title: "Renamed" }));
    expect(store.get("rust-book")).toMatchObject({ notes: "n2", meta: { title: "Renamed" } });
  });

  it("changing type moves the file", async () => {
    const res = await fetch(`${base}/api/items/post`, json("PATCH", { type: "video" }));
    expect((await res.json()).path).toBe("library/video/post.md");
    expect(store.items().filter((i) => i.meta.id === "post")).toHaveLength(1);
  });

  it("404 and 400", async () => {
    expect((await fetch(`${base}/api/items/nope`, json("PATCH", { status: "done" }))).status).toBe(404);
    const bad = async (body: unknown) => (await fetch(`${base}/api/items/post`, json("PATCH", body))).status;
    expect(await bad({ status: "finished" })).toBe(400);
    expect(await bad({ priority: "urgent" })).toBe(400);
    expect(await bad({ id: "other" })).toBe(400);
    expect(await bad({ added: "2020-01-01" })).toBe(400);
    expect(await bad({ notes: 3 })).toBe(400);
    expect(await bad({ tags: "x" })).toBe(400);
    expect(await bad({ url: "not a url" })).toBe(400);
    expect(store.get("post")!.meta.status).toBe("started");
  });
});

describe("security", () => {
  it("rejects writes from foreign origins with 403", async () => {
    for (const origin of ["https://evil.example", "http://localhost:1", "null"]) {
      const post = await fetch(`${base}/api/items`, json("POST", { source: "https://example.com/e" }, { Origin: origin }));
      expect(post.status).toBe(403);
      const patch = await fetch(`${base}/api/items/post`, json("PATCH", { status: "done" }, { Origin: origin }));
      expect(patch.status).toBe(403);
    }
    expect(store.get("post")!.meta.status).toBe("started");
    expect(store.items()).toHaveLength(2);
  });

  it("allows chrome-extension and same-origin writes, with CORS headers for the extension", async () => {
    const ext = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    const res = await fetch(`${base}/api/items`, json("POST", { source: "https://example.com/ext", title: "Ext" }, { Origin: ext }));
    expect(res.status).toBe(201);
    expect(res.headers.get("access-control-allow-origin")).toBe(ext);
    const same = await fetch(`${base}/api/items/post`, json("PATCH", { priority: "next" }, { Origin: base }));
    expect(same.status).toBe(200);
    expect(same.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("gives extension GETs the CORS header, foreign GETs none", async () => {
    const ext = "chrome-extension://abc";
    expect((await fetch(`${base}/api/health`, { headers: { Origin: ext } })).headers.get("access-control-allow-origin")).toBe(ext);
    expect((await fetch(`${base}/api/health`, { headers: { Origin: "https://evil.example" } })).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers preflight for extensions and refuses it for others", async () => {
    const ext = "chrome-extension://abc";
    const ok = await fetch(`${base}/api/items`, { method: "OPTIONS", headers: { Origin: ext, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(ext);
    expect(ok.headers.get("access-control-allow-headers")).toMatch(/content-type/i);
    expect(ok.headers.get("access-control-allow-methods")).toMatch(/POST/);
    expect(ok.headers.get("access-control-allow-methods")).toMatch(/PATCH/);
    const evil = await fetch(`${base}/api/items`, { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
    expect(evil.status).toBe(403);
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("requires application/json on writes", async () => {
    for (const ct of ["text/plain", "application/x-www-form-urlencoded"]) {
      const res = await fetch(`${base}/api/items`, { method: "POST", headers: { "Content-Type": ct }, body: JSON.stringify({ source: "https://example.com/t" }) });
      expect(res.status).toBe(415);
    }
    const none = await fetch(`${base}/api/items/post`, { method: "PATCH", body: "{}" });
    expect(none.status).toBe(415);
  });

  it("refuses foreign Host headers (DNS rebinding)", async () => {
    const { request } = await import("node:http");
    const status = await new Promise<number>((ok) => {
      const r = request(`${base}/api/items`, { headers: { Host: "evil.example" } }, (res) => { res.resume(); ok(res.statusCode!); });
      r.end();
    });
    expect(status).toBe(403);
  });

  it("binds to loopback only", () => {
    expect((app.server.address() as any).address).toBe("127.0.0.1");
  });
});
