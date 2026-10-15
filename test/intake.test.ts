import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addSource, guessTypeFromUrl, sameUrl, titleFromFilename } from "../src/core/intake.ts";
import { ItemError, Store, today } from "../src/core/store.ts";
import { tempStore } from "./helpers.ts";

// Guard against accidental network calls.
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network disabled in tests"))));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("guessTypeFromUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc", "video"],
    ["https://youtu.be/abc", "video"],
    ["https://m.youtube.com/watch?v=abc", "video"],
    ["https://open.spotify.com/episode/123", "podcast"],
    ["https://www.coursera.org/learn/ml", "course"],
    ["https://example.com/post", "link"],
    ["https://notyoutube.com/x", "link"],
  ])("%s → %s", (url, type) => {
    expect(guessTypeFromUrl(new URL(url))).toBe(type);
  });
});

describe("titleFromFilename", () => {
  it.each([
    ["Level_up_your_code_e-book.pdf", "Level up your code e-book"],
    ["books/Clean__Code.epub", "Clean Code"],
    ["  spaced   out .md", "spaced out"],
  ])("%j → %j", (name, title) => {
    expect(titleFromFilename(name)).toBe(title);
  });
});

describe("sameUrl", () => {
  it("treats a missing trailing slash on the host as the same page", () => {
    expect(sameUrl("https://neovim.io", "https://neovim.io/")).toBe(true);
    expect(sameUrl("https://a.com/x", "https://a.com/y")).toBe(false);
    expect(sameUrl(null, "https://a.com/")).toBe(false);
  });
});

describe("addSource", () => {
  it("refuses a URL already stored without its trailing slash", async () => {
    const store = tempStore();
    store.save({ id: "neovim", type: "link", title: "Neovim", url: "https://neovim.io", added: "2026-09-03" });
    await expect(addSource(store, "https://neovim.io/", { fetchTitle: false })).rejects.toThrow(/already tracked as "neovim"/);
  });

  it("accepts a file inside the root when the root is reached through a symlink", async () => {
    const real = tempStore().root;
    mkdirSync(join(real, "books"));
    writeFileSync(join(real, "books", "a.pdf"), "x");
    const linkDir = mkdtempSync(join(tmpdir(), "self-education-link-"));
    const link = join(linkDir, "root");
    symlinkSync(real, link);
    try {
      const item = await addSource(new Store(link), join(real, "books", "a.pdf"));
      expect(item.meta.file).toBe(join("books", "a.pdf"));
    } finally {
      rmSync(linkDir, { recursive: true }); // removes the link, not its target
    }
  });

  it("uses an explicit id and refuses one that is taken", async () => {
    const store = tempStore();
    const item = await addSource(store, "https://example.com/long/path", { id: "short", fetchTitle: false });
    expect(item.path).toBe("library/link/short.md");
    await expect(addSource(store, "https://example.com/other", { id: "short", fetchTitle: false })).rejects.toThrow(/already taken/);
    expect(store.get("short")?.meta.url).toBe("https://example.com/long/path");
  });

  it("adds a URL without fetching a title", async () => {
    const store = tempStore();
    const item = await addSource(store, "https://www.youtube.com/watch/abc/", { fetchTitle: false });
    expect(item.meta).toMatchObject({
      id: "www-youtube-com-watch-abc",
      type: "video",
      title: "www.youtube.com/watch/abc",
      url: "https://www.youtube.com/watch/abc/",
      added: today(),
      status: "on-shelf",
    });
    expect(store.get(item.meta.id)).toBeDefined();
  });

  it("applies title, type and extra fields", async () => {
    const store = tempStore();
    const item = await addSource(store, "https://example.com/a", {
      title: "Great Post",
      type: "course",
      extra: { priority: "today", tags: ["x"] },
    });
    expect(item.meta).toMatchObject({ id: "great-post", type: "course", title: "Great Post", priority: "today", tags: ["x"] });
  });

  it("throws on a duplicate URL", async () => {
    const store = tempStore();
    await addSource(store, "https://example.com/a", { fetchTitle: false });
    await expect(addSource(store, "https://example.com/a", { fetchTitle: false })).rejects.toThrow(ItemError);
  });

  it("adds a file inside the root as a book", async () => {
    const store = tempStore();
    mkdirSync(join(store.root, "books"));
    const abs = join(store.root, "books", "Clean_Code.pdf");
    writeFileSync(abs, "");
    const item = await addSource(store, abs);
    expect(item.meta).toMatchObject({ id: "clean-code", type: "book", title: "Clean Code", file: join("books", "Clean_Code.pdf") });
    await expect(addSource(store, abs)).rejects.toThrow(/already tracked as "clean-code"/);
  });

  it("adds a non-book file as a link", async () => {
    const store = tempStore();
    const abs = join(store.root, "notes.txt");
    writeFileSync(abs, "hi");
    expect((await addSource(store, abs)).meta.type).toBe("link");
  });

  it("rejects a file outside the root", async () => {
    const store = tempStore();
    const outside = mkdtempSync(join(tmpdir(), "self-education-outside-"));
    try {
      const abs = join(outside, "book.pdf");
      writeFileSync(abs, "");
      await expect(addSource(store, abs)).rejects.toThrow(/inside the repo/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("accepts a file whose name merely starts with ..", async () => {
    const store = tempStore();
    const abs = join(store.root, "..notes.pdf");
    writeFileSync(abs, "");
    expect((await addSource(store, abs)).meta.file).toBe("..notes.pdf");
  });

  it("rejects a missing file", async () => {
    await expect(addSource(tempStore(), "/definitely/not/here.pdf")).rejects.toThrow(/not a file or URL/);
  });
});
