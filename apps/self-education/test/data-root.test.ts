import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addSource } from "../src/core/intake.ts";
import { REPO_ROOT, Store } from "../src/core/store.ts";

describe("shared data folder", () => {
  it("Store.fromEnv: LEARN_ROOT wins, then the data folder for library/, books/ and inbox/, with site/ in this app", () => {
    expect(Store.fromEnv({ LEARN_ROOT: "/tmp/copy", CAREER_DATA: "/data" })).toMatchObject({ root: "/tmp/copy", filesRoot: "/tmp/copy", siteRoot: "/tmp/copy" });
    expect(Store.fromEnv({ CAREER_DATA: "/data" })).toMatchObject({ root: "/data", filesRoot: "/data", siteRoot: REPO_ROOT });
  });

  it("keeps items in the data folder and file paths relative to the files root", async () => {
    const data = mkdtempSync(join(tmpdir(), "se-data-"));
    const files = mkdtempSync(join(tmpdir(), "se-files-"));
    mkdirSync(join(files, "books"));
    writeFileSync(join(files, "books", "a.pdf"), "%PDF-1.4");
    const store = new Store(data, files);
    const item = await addSource(store, join(files, "books", "a.pdf"), { id: "a-book" });
    expect(item.meta.file).toBe("books/a.pdf");
    expect(item.path).toBe(join("library", "book", "a-book.md"));
    expect(new Store(data).get("a-book")?.meta.file).toBe("books/a.pdf");
  });
});
