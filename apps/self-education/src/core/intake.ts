import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Item, ItemInput, ItemType } from "./schema.ts";
import { ItemError, Store, today } from "./store.ts";

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/;
const PODCAST_HOSTS = /(^|\.)(podcasts\.apple\.com|open\.spotify\.com|overcast\.fm|pca\.st)$/;
const COURSE_HOSTS = /(^|\.)(coursera\.org|udemy\.com|edx\.org|frontendmasters\.com|egghead\.io|pluralsight\.com)$/;
const BOOK_EXTS = new Set([".pdf", ".epub", ".mobi", ".djvu", ".azw3"]);

export function guessTypeFromUrl(url: URL): ItemType {
  const host = url.hostname.replace(/^www\./, "");
  if (VIDEO_HOSTS.test(host)) return "video";
  if (PODCAST_HOSTS.test(host)) return "podcast";
  if (COURSE_HOSTS.test(host)) return "course";
  return "link";
}

/**
 * True when two URLs point at the same page once normalised: "https://neovim.io" and
 * "https://neovim.io/" are equal. Older items (e.g. migrated ones) store URLs as typed,
 * while browsers and `new URL()` add the trailing slash.
 */
export function sameUrl(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const norm = (u: string) => {
    try {
      return new URL(u).href;
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
}

/** Turns "Level_up_your_code_e-book.pdf" into "Level up your code e-book". */
export function titleFromFilename(name: string): string {
  return basename(name, extname(name)).replace(/_+/g, " ").replace(/\s+/g, " ").trim();
}

/** Best-effort og:title / <title> lookup; returns null on any failure so adding works offline. */
export async function fetchPageTitle(url: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !res.headers.get("content-type")?.includes("html")) return null;
    const html = (await res.text()).slice(0, 200_000);
    const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
    const title = og?.[1] ?? /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1];
    return title ? decodeEntities(title).trim() : null;
  } catch {
    return null;
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

export interface AddOptions {
  /** Explicit id; default is a slug of the title. */
  id?: string;
  title?: string;
  type?: ItemType;
  fetchTitle?: boolean;
  /** Any other fields to set, e.g. priority, tags, added. */
  extra?: Partial<ItemInput>;
}

/** Creates an item from a URL or a file inside the repo. Richer metadata comes later via /learn-intake. */
export async function addSource(store: Store, source: string, opts: AddOptions = {}): Promise<Item> {
  const items = store.items();
  let input: ItemInput;

  if (/^https?:\/\//i.test(source)) {
    const url = new URL(source);
    const dup = items.find((i) => sameUrl(i.meta.url, url.href));
    if (dup) throw new ItemError(`already tracked as "${dup.meta.id}"`);
    const fetched = opts.title || opts.fetchTitle === false ? null : await fetchPageTitle(url.href);
    const title = opts.title ?? fetched ?? url.hostname + url.pathname.replace(/\/$/, "");
    input = { id: "", type: opts.type ?? guessTypeFromUrl(url), title, url: url.href, added: today() };
  } else {
    const abs = isAbsolute(source) ? source : resolve(process.cwd(), source);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new ItemError(`not a file or URL: ${source}`);
    // Compare real paths: on macOS /var is a symlink to /private/var, so equal locations can be spelled differently.
    const file = relative(realpathSync(store.filesRoot), realpathSync(abs));
    if (file === ".." || file.startsWith(`..${sep}`) || isAbsolute(file)) throw new ItemError(`file must live inside the repo (e.g. books/): ${source}`);
    const dup = items.find((i) => i.meta.file === file);
    if (dup) throw new ItemError(`already tracked as "${dup.meta.id}"`);
    const type = opts.type ?? (BOOK_EXTS.has(extname(abs).toLowerCase()) ? "book" : "link");
    input = { id: "", type, title: opts.title ?? titleFromFilename(abs), file, added: today() };
  }

  input = { ...input, ...opts.extra };
  if (opts.id) {
    // An explicit id must be free: save() would otherwise silently overwrite that item.
    if (items.some((i) => i.meta.id === opts.id)) throw new ItemError(`id "${opts.id}" is already taken`);
    input.id = opts.id;
  } else {
    input.id = store.uniqueId(input.title);
  }
  return store.save(input);
}
