// In-memory stand-in for `learn serve`, implementing the API contract the extension uses.
// Also serves the extension at /ext/ with a stubbed chrome.* API (/ext/popup.html) for browser-pane checks.
// Run: node extension/mock-server.mjs [port]     (default 7878)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const items = new Map(); // url -> item
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 4).join("-") || "item";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", ...cors });
  res.end(JSON.stringify(body));
};

const STUB = `<script>
const q = new URLSearchParams(location.search);
const tabs = [
  { id: 1, active: true, url: "https://example.com/great-article", title: "A great article about profiling" },
  { id: 2, url: "https://github.com/i3ur/self-education", title: "i3ur/self-education" },
  { id: 3, url: "https://example.com/already-saved", title: "Already saved page" },
  { id: 4, url: "https://example.com/dup-conflict", title: "Server says duplicate" },
  { id: 5, url: "https://example.com/bad", title: "Server says error (400)" },
  { id: 6, url: "chrome://extensions", title: "Extensions" },
  { id: 7, url: "file:///Users/me/notes.pdf", title: "notes.pdf" },
  { id: 8, url: "about:blank", title: "" },
  { id: 9, url: "https://www.youtube.com/watch?v=course1", title: "Full course: Unity DOTS" },
  { id: 10, url: "https://www.youtube.com/watch?v=cats", title: "Funny cats compilation" },
  { id: 11, url: "https://arxiv.org/abs/2401.00001", title: "A paper on agents" },
  { id: 12, url: "https://example.com/files/book.pdf", title: "book.pdf" },
  { id: 13, url: "https://blog.example.org/posts/profiling", title: "Profiling in practice" },
  { id: 14, url: "https://mail.google.com/mail/u/0/#inbox", title: "Inbox" },
  { id: 15, url: "https://app.slack.com/client/T1/C1", title: "Slack" },
  { id: 16, url: "https://www.google.com/search?q=cats", title: "cats - Google Search" },
  { id: 17, url: "https://news.example.com/frontpage", title: "News front page" },
];
window.chrome = {
  tabs: { query: async (f) => (f.active ? tabs.filter((t) => t.active) : tabs) },
  storage: {
    sync: { get: async () => ({ server: q.get("server") || location.origin }), set: async () => {} },
    local: {
      get: async (k) => ({ [k]: JSON.parse(localStorage.getItem(k) || "null") ?? undefined }),
      set: async (o) => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); },
    },
  },
  runtime: { openOptionsPage() { location.href = "options.html" + location.search; } },
};
</script>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }

  if (url.pathname === "/api/health") return json(res, 200, { ok: true, version: "mock" });

  if (url.pathname === "/api/items" && req.method === "GET") {
    const u = url.searchParams.get("url");
    const hit = items.get(u);
    return json(res, 200, hit ? [hit] : []);
  }

  if (url.pathname === "/api/items" && req.method === "POST") {
    let raw = "";
    for await (const c of req) raw += c;
    let body;
    try { body = JSON.parse(raw); } catch { return json(res, 400, { error: "invalid JSON" }); }
    if (typeof body.source !== "string" || !body.source) return json(res, 400, { error: "source is required" });
    if (body.source.includes("/bad")) return json(res, 400, { error: "cannot add this source" });
    const dup = items.get(body.source);
    if (dup) return json(res, 409, { error: `already in library as ${dup.meta.id}`, id: dup.meta.id });
    let id = slug(body.title || new URL(body.source).pathname);
    while ([...items.values()].some((i) => i.meta.id === id)) id += "-2";
    const item = {
      meta: { id, type: "link", title: body.title ?? id, url: body.source, status: "on-shelf", priority: body.priority ?? "someday", tags: body.tags ?? [] },
      notes: "", path: `library/link/${id}.md`,
    };
    items.set(body.source, item);
    return json(res, 201, item);
  }

  // static extension files (+ chrome stub in popup/options pages)
  if (url.pathname.startsWith("/ext/")) {
    const rel = normalize(url.pathname.slice(5)).replace(/^(\.\.[/\\])+/, "");
    try {
      let data = await readFile(join(here, rel));
      const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png" };
      if (rel.endsWith(".html")) data = Buffer.from(data.toString().replace("<head>", "<head>" + STUB));
      res.writeHead(200, { "Content-Type": types[extname(rel)] ?? "application/octet-stream" });
      return res.end(data);
    } catch {
      return json(res, 404, { error: "not found" });
    }
  }
  json(res, 404, { error: "not found" });
});

const port = Number(process.argv[2] ?? 7878);
server.listen(port, "127.0.0.1", () => console.log(`mock learn server on http://127.0.0.1:${port}  (popup: /ext/popup.html)`));
