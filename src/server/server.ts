import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, relative, resolve, sep, isAbsolute } from "node:path";
import { addSource } from "../core/intake.ts";
import { updateItem } from "../core/mutate.ts";
import { filterItems, sortItems } from "../core/query.ts";
import { ITEM_TYPES, PRIORITIES, STATUSES, type Item, type ItemInput } from "../core/schema.ts";
import { ItemError, REPO_ROOT, Store } from "../core/store.ts";
import { renderApp } from "./page.ts";

export const DEFAULT_PORT = 7878;
const MAX_BODY = 1_000_000;
const HOST = "127.0.0.1";
const PATCHABLE = new Set(["status", "priority", "tags", "title", "author", "goal", "summary", "type", "url", "file", "notes"]);
const FILE_TYPES: Record<string, string> = { ".pdf": "application/pdf", ".epub": "application/epub+zip" };

/** Thrown for problems the client caused; carries the HTTP status and any extra JSON fields. */
class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export interface ServerOptions {
  /** Fetch page titles when adding a URL without a title (tests turn this off). */
  fetchTitle?: boolean;
}

function version(): string {
  try {
    return JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const toJson = (i: Item) => ({ meta: i.meta, notes: i.notes, path: i.path });

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

/** Host headers a browser may legitimately use to reach us; anything else smells like DNS rebinding. */
function hostAllowed(host: string | undefined, port: number): boolean {
  return !!host && [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase());
}

const isExtensionOrigin = (o: string) => /^chrome-extension:\/\/[\w-]+$/.test(o);

/** Same-origin or a Chrome extension. A missing Origin (curl, same-origin GET) is not a cross-site request. */
function originAllowed(origin: string, host: string | undefined): boolean {
  return origin === `http://${host}` || isExtensionOrigin(origin);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body too large");
    chunks.push(c as Buffer);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "body is not valid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "body must be a JSON object");
  return body as Record<string, unknown>;
}

function oneOf<T extends string>(name: string, allowed: readonly T[], v: unknown): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new HttpError(400, `${name} must be one of: ${allowed.join(", ")}`);
  return v as T;
}

function listOf<T extends string>(name: string, allowed: readonly T[], v: string | null): T[] | undefined {
  if (!v) return undefined;
  return v.split(",").map((s) => oneOf(name, allowed, s.trim()));
}

function stringList(name: string, v: unknown): string[] {
  if (!Array.isArray(v) || v.some((t) => typeof t !== "string")) throw new HttpError(400, `${name} must be an array of strings`);
  return v.map((t: string) => t.trim()).filter(Boolean);
}

function optString(name: string, v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new HttpError(400, `${name} must be a string`);
  return v;
}

export function createApp(store: Store, opts: ServerOptions = {}) {
  const fetchTitle = opts.fetchTitle ?? true;
  const ver = version();
  let port = 0;

  const getItem = (id: string) => {
    const item = store.get(id);
    if (!item) throw new HttpError(404, `no item with id "${id}"`);
    return item;
  };

  function list(url: URL): Item[] {
    const q = url.searchParams;
    let items = filterItems(store.items(), {
      status: listOf("status", STATUSES, q.get("status")),
      priority: listOf("priority", PRIORITIES, q.get("priority")),
      type: listOf("type", ITEM_TYPES, q.get("type")),
      tag: q.get("tag") ? q.get("tag")!.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
      text: q.get("q") || undefined,
    });
    const exact = q.get("url");
    if (exact !== null) items = items.filter((i) => i.meta.url === exact || i.meta.url === safeHref(exact));
    return sortItems(items);
  }

  async function create(req: IncomingMessage): Promise<Item> {
    const body = await readJson(req);
    if (typeof body.source !== "string" || !body.source.trim()) throw new HttpError(400, "source (URL or repo file) is required");
    const source = body.source.trim();
    const extra: Partial<ItemInput> = {};
    if (body.priority !== undefined) extra.priority = oneOf("priority", PRIORITIES, body.priority);
    if (body.tags !== undefined) extra.tags = stringList("tags", body.tags);
    const type = body.type === undefined ? undefined : oneOf("type", ITEM_TYPES, body.type);
    const title = optString("title", body.title)?.trim() || undefined;
    const id = optString("id", body.id);

    if (/^https?:\/\//i.test(source)) {
      try {
        new URL(source);
      } catch {
        throw new HttpError(400, `invalid URL: ${source}`);
      }
    }
    try {
      // Relative file paths mean "inside the library root", not wherever the server was started.
      const src = /^https?:\/\//i.test(source) || isAbsolute(source) ? source : resolve(store.root, source);
      return await addSource(store, src, { id, title, type, fetchTitle, extra });
    } catch (e) {
      if (!(e instanceof ItemError)) throw e;
      const dup = /already tracked as "([^"]+)"/.exec(e.message);
      if (dup) throw new HttpError(409, e.message, { id: dup[1] });
      throw new HttpError(400, e.message);
    }
  }

  async function patch(req: IncomingMessage, id: string): Promise<Item> {
    const body = await readJson(req);
    for (const k of Object.keys(body)) if (!PATCHABLE.has(k)) throw new HttpError(400, `field "${k}" cannot be changed`);
    getItem(id);
    const { notes, ...fields } = body;
    if (notes !== undefined && typeof notes !== "string") throw new HttpError(400, "notes must be a string");
    if (fields.tags !== undefined) fields.tags = stringList("tags", fields.tags);
    try {
      return updateItem(store, id, fields as Partial<ItemInput>, notes as string | undefined);
    } catch (e) {
      if (e instanceof ItemError) throw new HttpError(400, e.message);
      throw e;
    }
  }

  function serveFile(res: ServerResponse, id: string) {
    const rel = getItem(id).meta.file;
    if (!rel) throw new HttpError(404, "item has no local file");
    const abs = resolve(store.root, rel);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new HttpError(404, "file not found");
    const back = relative(realpathSync(store.root), realpathSync(abs));
    if (back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back)) throw new HttpError(404, "file not found");
    res.writeHead(200, { "Content-Type": FILE_TYPES[extname(abs).toLowerCase()] ?? "application/octet-stream", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" });
    createReadStream(abs).pipe(res);
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host;
    if (!hostAllowed(host, port)) throw new HttpError(403, "unexpected Host header");
    const url = new URL(req.url ?? "/", `http://${host}`);
    const method = req.method ?? "GET";
    const origin = req.headers.origin;

    if (origin !== undefined) {
      const allowed = originAllowed(origin, host);
      if (method === "OPTIONS" && !allowed) throw new HttpError(403, "origin not allowed");
      if (allowed && isExtensionOrigin(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      if (!allowed && (method === "POST" || method === "PATCH")) throw new HttpError(403, "origin not allowed");
    }

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      });
      return res.end();
    }

    const path = url.pathname;
    if (method === "GET" && path === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(renderApp());
    }
    if (method === "GET" && path === "/api/health") return send(res, 200, { ok: true, version: ver });
    if (path === "/api/items") {
      if (method === "GET") return send(res, 200, list(url).map(toJson));
      if (method === "POST") return send(res, 201, toJson(await create(req)));
      throw new HttpError(405, "method not allowed");
    }
    const m = /^\/api\/items\/([^/]+)$/.exec(path);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (method === "GET") return send(res, 200, toJson(getItem(id)));
      if (method === "PATCH") return send(res, 200, toJson(await patch(req, id)));
      throw new HttpError(405, "method not allowed");
    }
    const f = /^\/files\/([^/]+)$/.exec(path);
    if (f && method === "GET") return serveFile(res, decodeURIComponent(f[1]));
    throw new HttpError(404, "not found");
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (e instanceof HttpError) return send(res, e.status, { ...e.extra, error: e.message });
      console.error(e);
      send(res, 500, { error: "internal error" });
    });
  });

  return {
    server,
    /** Starts listening on 127.0.0.1 (port 0 picks a free one) and returns the port. */
    listen(wanted = DEFAULT_PORT): Promise<number> {
      return new Promise((ok, fail) => {
        server.once("error", fail);
        server.listen(wanted, HOST, () => {
          port = (server.address() as { port: number }).port;
          ok(port);
        });
      });
    },
    close: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}

function safeHref(s: string): string | null {
  try {
    return new URL(s).href;
  } catch {
    return null;
  }
}
