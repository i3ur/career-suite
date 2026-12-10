import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";
import { findDataRoot, LIBRARY_FOLDER } from "@career/core";
import { ITEM_TYPES, ItemSchema, type Item, type ItemInput, type ItemMeta } from "./schema.ts";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

export class ItemError extends Error {}

export function parseItem(text: string, path: string): Item {
  const m = FRONTMATTER.exec(text.replace(/\r\n/g, "\n"));
  if (!m) throw new ItemError(`${path}: missing YAML frontmatter`);
  const result = ItemSchema.safeParse(parse(m[1]!) ?? {});
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new ItemError(`${path}: invalid item\n  ${issues.join("\n  ")}`);
  }
  return { meta: result.data, notes: m[2]!.trim(), path };
}

// Defaults zod fills in for optional fields, used to keep them out of files.
const DEFAULTS: Record<string, unknown> = ItemSchema.parse({ id: "x", type: "link", title: "x", added: "2000-01-01" });
const ALWAYS_WRITTEN = new Set(["id", "type", "title", "added", "status", "priority"]);

/** Drops fields still at their default (zod restores them on read), except the ones worth seeing in every file. */
function compact(meta: ItemMeta): Partial<ItemMeta> {
  return Object.fromEntries(
    Object.entries(meta).filter(([k, v]) => ALWAYS_WRITTEN.has(k) || JSON.stringify(v) !== JSON.stringify(DEFAULTS[k])),
  );
}

export function serializeItem(meta: ItemMeta, notes: string): string {
  const yaml = stringify(compact(meta), { lineWidth: 0 }).trimEnd();
  const body = notes.trim();
  return `---\n${yaml}\n---\n${body ? `\n${body}\n` : ""}`;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/c#/g, "csharp")
    .replace(/\.net/g, "dotnet")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "") || "item";
}

/** YYYY-MM-DD in the local timezone (toISOString would give the UTC date). */
export function localDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): string {
  return localDate();
}

export class Store {
  /**
   * @param root folder holding `library/` (the item files)
   * @param filesRoot folder that item `file:` paths are relative to (books/, inbox/); defaults to `root`
   * @param siteRoot folder that holds the generated `site/`; defaults to `filesRoot`
   */
  constructor(
    readonly root: string = REPO_ROOT,
    readonly filesRoot: string = root,
    readonly siteRoot: string = filesRoot,
  ) {}

  /**
   * The store the CLI and server use:
   * - LEARN_ROOT: a scratch copy holding everything (library/, books/, ...);
   * - else the shared data folder (CAREER_DATA, or a `.career-data` file in the career-suite root) holds
   *   library/, books/ and inbox/, while the generated site/ stays in this app folder;
   * - else everything in this app folder.
   */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): Store {
    if (env.LEARN_ROOT) return new Store(env.LEARN_ROOT);
    const data = findDataRoot({ env });
    return data ? new Store(data, data, REPO_ROOT) : new Store(REPO_ROOT);
  }

  get libraryDir() {
    return join(this.root, LIBRARY_FOLDER);
  }

  pathFor(meta: Pick<ItemMeta, "type" | "id">): string {
    return join(LIBRARY_FOLDER, meta.type, `${meta.id}.md`);
  }

  /** Loads every item. Invalid files are collected rather than aborting the whole load. */
  loadAll(): { items: Item[]; errors: ItemError[] } {
    const items: Item[] = [];
    const errors: ItemError[] = [];
    for (const type of ITEM_TYPES) {
      const dir = join(this.libraryDir, type);
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir).sort()) {
        if (!name.endsWith(".md")) continue;
        const rel = relative(this.root, join(dir, name));
        try {
          const item = parseItem(readFileSync(join(dir, name), "utf8"), rel);
          if (item.meta.type !== type) throw new ItemError(`${rel}: type "${item.meta.type}" does not match folder "${type}"`);
          items.push(item);
        } catch (e) {
          errors.push(e instanceof ItemError ? e : new ItemError(`${rel}: ${(e as Error).message}`));
        }
      }
    }
    return { items, errors };
  }

  items(): Item[] {
    return this.loadAll().items;
  }

  get(id: string): Item | undefined {
    return this.items().find((i) => i.meta.id === id);
  }

  /** Validates and writes an item; returns the saved item. */
  save(input: ItemInput, notes = ""): Item {
    const meta = ItemSchema.parse(input);
    const path = this.pathFor(meta);
    mkdirSync(dirname(join(this.root, path)), { recursive: true });
    writeFileSync(join(this.root, path), serializeItem(meta, notes));
    return { meta, notes: notes.trim(), path };
  }

  /** Picks an id not already taken, suffixing -2, -3, … when needed. */
  uniqueId(base: string): string {
    const taken = new Set(this.items().map((i) => i.meta.id));
    const slug = slugify(base);
    if (!taken.has(slug)) return slug;
    for (let n = 2; ; n++) if (!taken.has(`${slug}-${n}`)) return `${slug}-${n}`;
  }
}
