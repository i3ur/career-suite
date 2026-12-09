import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../src/core/store.ts";

// tsx is installed in the career-suite root.
const TSX = resolve(import.meta.dirname, "../../../node_modules/.bin/tsx");
const CLI = resolve(import.meta.dirname, "../src/cli/index.ts");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "self-education-cli-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function learn(...args: string[]) {
  const r = spawnSync(TSX, [CLI, ...args], { env: { ...process.env, LEARN_ROOT: root, NO_COLOR: "1" }, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function addBook(name = "Deep_Work.pdf") {
  mkdirSync(join(root, "books"), { recursive: true });
  writeFileSync(join(root, "books", name), "x");
  const r = learn("add", join(root, "books", name), "-p", "next", "--tags", "focus, work");
  expect(r.code).toBe(0);
  return r;
}

describe("learn add", () => {
  it("adds a file inside the root", () => {
    const r = addBook();
    expect(r.out).toContain("Deep Work");
    expect(r.out).toContain("#focus #work");
    const item = new Store(root).get("deep-work");
    expect(item?.meta).toMatchObject({ type: "book", priority: "next", file: "books/Deep_Work.pdf" });
  });

  it("adds a URL with --no-fetch and --title", () => {
    const r = learn("add", "https://example.com/post", "--no-fetch", "--title", "A post", "-t", "link");
    expect(r.code).toBe(0);
    expect(new Store(root).get("a-post")?.meta.url).toBe("https://example.com/post");
  });

  it("rejects an invalid priority", () => {
    const r = learn("add", "https://example.com", "--no-fetch", "-p", "urgent");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("urgent");
  });
});

describe("learn set", () => {
  it("changes priority and tags, and clears nullable fields", () => {
    addBook();
    expect(learn("set", "deep-work", "priority=today", "tags=a,b", "author=Cal Newport").code).toBe(0);
    let meta = new Store(root).get("deep-work")!.meta;
    expect(meta).toMatchObject({ priority: "today", tags: ["a", "b"], author: "Cal Newport" });
    expect(learn("set", "deep-work", "author=null").code).toBe(0);
    meta = new Store(root).get("deep-work")!.meta;
    expect(meta.author).toBeNull();
  });

  it("fails on an unknown id with a one-line error", () => {
    const r = learn("set", "nope", "priority=today");
    expect(r.code).toBe(1);
    expect(r.err.trim().split("\n")).toEqual(['error: no item with id "nope"']);
  });

  it("fails on an invalid value with a one-line error", () => {
    addBook();
    const r = learn("set", "deep-work", "priority=urgent");
    expect(r.code).toBe(1);
    expect(r.err.trim().split("\n")).toHaveLength(1);
    expect(r.err).toMatch(/^error: priority:/);
    const r2 = learn("set", "deep-work", "url=not a url");
    expect(r2.code).toBe(1);
    expect(r2.err.trim().split("\n")).toHaveLength(1);
  });

  it("lists allowed fields for an unknown field", () => {
    addBook();
    const r = learn("set", "deep-work", "colour=red");
    expect(r.code).toBe(1);
    expect(r.err).toContain("allowed: status, priority");
  });
});

describe("status shortcuts", () => {
  it("start then done sets dates; shelve clears them", () => {
    addBook();
    expect(learn("start", "deep-work").code).toBe(0);
    let meta = new Store(root).get("deep-work")!.meta;
    expect(meta.status).toBe("started");
    expect(meta.started).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(meta.finished).toBeNull();

    expect(learn("done", "deep-work").code).toBe(0);
    meta = new Store(root).get("deep-work")!.meta;
    expect(meta.status).toBe("done");
    expect(meta.finished).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    expect(learn("shelve", "deep-work").code).toBe(0);
    meta = new Store(root).get("deep-work")!.meta;
    expect(meta).toMatchObject({ status: "on-shelf", started: null, finished: null });
  });

  it("drop marks dropped; unknown id fails", () => {
    addBook();
    expect(learn("drop", "deep-work").out).toContain("✗");
    const r = learn("start", "ghost");
    expect(r.code).toBe(1);
    expect(r.err).toContain("ghost");
  });
});

describe("learn show", () => {
  it("prints all non-empty fields and the notes", () => {
    addBook();
    learn("set", "deep-work", "author=Cal Newport", "summary=Focus matters", "goal=ship more");
    const file = join(root, "library", "book", "deep-work.md");
    appendFileSync(file, "\nMy notes here\n");
    const r = learn("show", "deep-work");
    expect(r.code).toBe(0);
    for (const s of ["Deep Work", "deep-work", "Cal Newport", "books/Deep_Work.pdf", "#focus #work", "ship more", "Focus matters", "My notes here"]) {
      expect(r.out).toContain(s);
    }
    expect(r.out).toMatch(/added\s+\d{4}-\d{2}-\d{2}/);
    expect(r.out).not.toMatch(/^started/m);
    expect(r.out).not.toMatch(/^url/m);
  });

  it("fails on an unknown id with a one-line error", () => {
    const r = learn("show", "nope");
    expect(r.code).toBe(1);
    expect(r.err.trim().split("\n")).toEqual(['error: no item with id "nope"']);
  });
});

describe("learn list --long", () => {
  it("adds a dates + summary line under each row", () => {
    addBook();
    learn("set", "deep-work", "summary=Focus matters");
    learn("start", "deep-work");
    const lines = learn("list", "--long").out.trimEnd().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Deep Work");
    expect(lines[1]).toMatch(/^ {4}added \d{4}-\d{2}-\d{2}  started \d{4}-\d{2}-\d{2} — Focus matters$/);
    expect(learn("list", "-l").out).toBe(learn("list", "--long").out);
    expect(learn("list").out.trimEnd().split("\n")).toHaveLength(1);
  });
});
