import { lookup } from "node:dns/promises";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BlockList, isIP } from "node:net";

// Turns a pasted job URL into posting text. Most career sites embed the
// posting as schema.org JobPosting JSON-LD for search engines, even when the
// page itself is built in the browser (Microsoft, Workday, Ashby); others
// render it as plain HTML (Greenhouse, Amazon). Pages that do neither need
// the text pasted by hand.

export type FetchedPosting = {
  url: string;
  title?: string;
  text: string;
  source: "json-ld" | "page-text" | "file";
};

export class PostingError extends Error {}

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;
const MIN_DESCRIPTION_CHARS = 300;
const MIN_PAGE_TEXT_CHARS = 800;
const MAX_TEXT_CHARS = 30_000;
const USER_AGENT = "Mozilla/5.0 (compatible; gap-checker/0.1; +https://github.com/i3ur/gap-checker)";

export function asUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (/\s/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const FILE_EXTENSIONS = new Set([".txt", ".md", ".markdown", ".html", ".htm"]);

// A pasted local path: absolute, relative with a supported extension, ~/..., or a file:// URL, optionally quoted or
// shell-escaped (as drag-and-drop into a terminal produces). Returns null for
// anything else, which is then treated as posting text.
export function asLocalPath(input: string): string | null {
  let trimmed = input.trim();
  if (/\n/.test(trimmed)) return null;
  trimmed = trimmed.replace(/^(["'])(.*)\1$/, "$2");
  if (/^file:\/\//i.test(trimmed)) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return null;
    }
  }
  const path = trimmed.replace(/\\(.)/g, "$1");
  if (path === "~" || path.startsWith("~/")) return homedir() + path.slice(1);
  if (isAbsolute(path)) return path;
  // A relative path (resolved against the server's working directory) only
  // counts when it names a supported file, so ordinary text isn't mistaken for one.
  const relative = path.replace(/^@/, "");
  return FILE_EXTENSIONS.has(extname(relative).toLowerCase()) && relative.length < 500 ? resolve(relative) : null;
}

export async function readPostingFile(path: string): Promise<FetchedPosting> {
  const ext = extname(path).toLowerCase();
  if (!FILE_EXTENSIONS.has(ext)) {
    throw new PostingError(`Can't read ${ext || "that"} file. Use a .txt, .md or .html file, or paste the posting text.`);
  }
  let raw: string;
  try {
    if ((await stat(path)).size > MAX_BYTES) throw new PostingError("That file is too large to be a job posting.");
    raw = await readFile(path, "utf8");
  } catch (e) {
    if (e instanceof PostingError) throw e;
    throw new PostingError(`Could not read ${path}: ${(e as NodeJS.ErrnoException).code === "ENOENT" ? "no such file" : (e as Error).message}.`);
  }
  const isHtml = ext === ".html" || ext === ".htm";
  const text = (isHtml ? jobPostingFromJsonLd(raw)?.text ?? visibleText(raw) : raw).trim().slice(0, MAX_TEXT_CHARS);
  return { url: path, title: isHtml ? pageTitle(raw) : undefined, text, source: "file" };
}

export async function fetchPosting(url: URL): Promise<FetchedPosting> {
  const { html, finalUrl } = await fetchHtml(url);
  const fromJsonLd = jobPostingFromJsonLd(html);
  if (fromJsonLd && fromJsonLd.text.length >= MIN_DESCRIPTION_CHARS) {
    return { url: finalUrl, ...fromJsonLd, source: "json-ld" };
  }
  const text = visibleText(html);
  if (text.length >= MIN_PAGE_TEXT_CHARS) {
    return { url: finalUrl, title: pageTitle(html), text: text.slice(0, MAX_TEXT_CHARS), source: "page-text" };
  }
  throw new PostingError(
    `Could not read a job description from ${url.hostname}: the page builds its content in the browser. Paste the posting text instead.`,
  );
}

// --- fetching -------------------------------------------------------------

// The server fetches URLs that users type, so it must not reach the host's
// own network (cloud metadata, cluster services, localhost).
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) PRIVATE.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv6");
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  // IPv4-mapped IPv6 (::ffff:10.0.0.1) is checked as IPv4.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return PRIVATE.check(mapped[1]!, "ipv4");
  return PRIVATE.check(address, family === 4 ? "ipv4" : "ipv6");
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new PostingError(`Could not resolve ${url.hostname}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new PostingError(`${url.hostname} is not a public address.`);
  }
}

async function fetchHtml(start: URL): Promise<{ html: string; finalUrl: string }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(url);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new PostingError(`Could not load ${url.hostname}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new PostingError("Redirected to a non-web URL.");
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new PostingError("That posting no longer exists (the page says it was removed).");
    if (!res.ok) throw new PostingError(`${url.hostname} answered ${res.status}. Paste the posting text instead.`);
    return { html: await readCapped(res), finalUrl: url.toString() };
  }
  throw new PostingError("Too many redirects.");
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// --- extraction -----------------------------------------------------------

type JsonLdNode = Record<string, unknown>;

function jsonLdNodes(html: string): JsonLdNode[] {
  const nodes: JsonLdNode[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      nodes.push(value as JsonLdNode);
      const graph = (value as JsonLdNode)["@graph"];
      if (graph) walk(graph);
    }
  };
  for (const m of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1]!.trim()));
    } catch {
      // Broken JSON-LD is common; skip it.
    }
  }
  return nodes;
}

function isJobPosting(node: JsonLdNode): boolean {
  const type = node["@type"];
  return type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"));
}

function str(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "name" in value && typeof value.name === "string") return value.name;
  return undefined;
}

export function jobPostingFromJsonLd(html: string): { title?: string; text: string } | null {
  const job = jsonLdNodes(html).find(isJobPosting);
  if (!job) return null;
  const title = str(job.title);
  const parts: string[] = [];
  if (title) parts.push(`Title: ${title}`);
  const org = str(job.hiringOrganization);
  if (org) parts.push(`Company: ${org}`);
  const locations = [job.jobLocation].flat().map(locationText).filter(Boolean);
  if (locations.length) parts.push(`Location: ${locations.join("; ")}`);
  for (const field of ["description", "responsibilities", "qualifications", "skills", "experienceRequirements", "educationRequirements"]) {
    const value = job[field];
    // Some sites escape the HTML inside JSON-LD (&lt;p&gt;); unescape it first.
    const text = typeof value === "string" ? htmlToText(/&lt;\w/.test(value) ? decodeEntities(value) : value) : str(value);
    if (text) parts.push(field === "description" ? text : `${field}: ${text}`);
  }
  return { title, text: parts.join("\n\n").slice(0, MAX_TEXT_CHARS) };
}

function locationText(place: unknown): string | undefined {
  const address = place && typeof place === "object" ? (place as JsonLdNode).address : undefined;
  if (!address || typeof address !== "object") return str(place);
  const a = address as JsonLdNode;
  return [str(a.addressLocality), str(a.addressRegion), str(a.addressCountry)].filter(Boolean).join(", ") || undefined;
}

function pageTitle(html: string): string | undefined {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1]!).trim() || undefined : undefined;
}

export function visibleText(html: string): string {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  return htmlToText(body.replace(/<(script|style|noscript|svg|template|nav|footer|header)\b[\s\S]*?<\/\1>/gi, " "));
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", bull: "•" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1]!.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}
