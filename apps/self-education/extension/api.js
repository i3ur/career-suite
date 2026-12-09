// Pure helpers + calls to the local `learn serve` API. No chrome.* usage here.

export const DEFAULT_SERVER = "http://127.0.0.1:7878";
export const PRIORITIES = ["today", "next", "someday", "note"];
export const DEFAULT_PRIORITY = "someday";

/** Strip whitespace and trailing slashes; fall back to the default. */
export function normalizeServer(value) {
  const v = (value ?? "").trim().replace(/\/+$/, "");
  return v || DEFAULT_SERVER;
}

/** "AI Agents, unity,, ai agents" -> ["ai-agents", "unity"] (lowercase kebab, deduped). */
export function parseTags(input) {
  const out = [];
  for (const raw of (input ?? "").split(",")) {
    const tag = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Only http(s) pages can be saved (not chrome://, about:, file://, extensions...). */
export function isSavableUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

/** Drop tabs without a savable URL and duplicate URLs within the window. */
export function savableTabs(tabs) {
  const seen = new Set();
  const out = [];
  for (const t of tabs) {
    if (!isSavableUrl(t.url) || seen.has(t.url)) continue;
    seen.add(t.url);
    out.push(t);
  }
  return out;
}

/** URLs that should start ticked: savable and not already in the library. */
export function defaultSelection(tabs, savedUrls) {
  return savableTabs(tabs).filter((t) => !savedUrls.has(t.url)).map((t) => t.url);
}

/** Clipboard text for the offline fallback: one URL per line. */
export function inboxText(urls) {
  return urls.length ? urls.join("\n") + "\n" : "";
}

/** Map an HTTP response (status + parsed body) to a per-tab result. */
export function mapResult(status, body) {
  if (status === 201) return { kind: "saved", id: body?.meta?.id ?? "" };
  if (status === 409) return { kind: "exists", id: body?.id ?? "", message: body?.error };
  return { kind: "error", message: body?.error || `HTTP ${status}` };
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** True when GET /api/health answers ok. */
export async function checkHealth(base, fetchFn = fetch) {
  try {
    const res = await fetchFn(`${base}/api/health`);
    if (!res.ok) return false;
    const body = await readJson(res);
    return body?.ok === true;
  } catch {
    return false;
  }
}

/** Existing items for an exact URL ([] when untracked or on error). */
export async function findItems(base, url, fetchFn = fetch) {
  try {
    const res = await fetchFn(`${base}/api/items?url=${encodeURIComponent(url)}`);
    if (!res.ok) return [];
    const body = await readJson(res);
    return Array.isArray(body) ? body : [];
  } catch {
    return [];
  }
}

/** Save one tab; never throws. */
export async function saveTab(base, tab, { priority = DEFAULT_PRIORITY, tags = [] } = {}, fetchFn = fetch) {
  try {
    const res = await fetchFn(`${base}/api/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: tab.url, title: tab.title || undefined, priority, tags }),
    });
    return mapResult(res.status, await readJson(res));
  } catch (e) {
    return { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}
