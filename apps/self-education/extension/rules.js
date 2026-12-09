// Built-in rules for guessing which tabs are learning material. Pure: no chrome.* or network.
// classify(url) -> { group: "work" | "suggested" | "call" | "other", reason, mixed, site: { key, hasAccount } }

export const GROUPS = ["call", "suggested", "other", "work"];

const WORK_HOSTS = [
  [/^mail\.google\.com$/, "mail"],
  [/^calendar\.google\.com$/, "calendar"],
  [/^(outlook\.(live|office|office365)\.com|outlook\.com)$/, "mail"],
  [/(^|\.)slack\.com$/, "chat"],
  [/^discord\.com$/, "chat"],
  [/^linear\.app$/, "work tool"],
  [/(^|\.)atlassian\.(net|com)$/, "work tool"],
  [/^jira\./, "work tool"],
  [/^(www\.)?notion\.so$/, "work tool"],
];
const AUTH_SEGMENTS = /(^|\/)(login|signin|sign-in|sign_in|oauth|oauth2|auth|sso)(\/|$)/i;
const LEARNING_PATH = /\/((p|blog|posts|docs|articles|learn)(\/|$)|tutorial)/i;

// Hosts where one domain mixes learning and everything else.
const MIXED = [/^youtube\.com$/, /^youtu\.be$/, /^github\.com$/, /^medium\.com$/, /(^|\.)medium\.com$/, /^x\.com$/, /^twitter\.com$/, /^reddit\.com$/];

const GITHUB_RESERVED = new Set(["notifications", "pulls", "issues", "settings", "marketplace", "explore", "topics", "search", "login", "orgs", "sponsors", "features"]);
const X_RESERVED = new Set(["home", "i", "search", "notifications", "explore", "messages", "settings", "intent", "hashtag", "compose"]);

function parse(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return { u, host, path: u.pathname, segs: u.pathname.split("/").filter(Boolean) };
  } catch {
    return null;
  }
}

/** Site key: hostname, or host + account segment on mixed hosts that show it in the URL. */
export function siteOf(url) {
  const p = parse(url);
  if (!p) return { key: String(url), hasAccount: false };
  const { host, segs } = p;
  const first = segs[0];
  const plain = { key: host, hasAccount: false };
  if (host === "github.com" && first && !GITHUB_RESERVED.has(first)) return { key: `${host}/${first}`, hasAccount: true };
  if (host === "medium.com" && first?.startsWith("@")) return { key: `${host}/${first}`, hasAccount: true };
  if (host === "youtube.com") {
    if (first?.startsWith("@")) return { key: `${host}/${first}`, hasAccount: true };
    if (first === "channel" && segs[1]) return { key: `${host}/channel/${segs[1]}`, hasAccount: true };
  }
  if ((host === "x.com" || host === "twitter.com") && first && !X_RESERVED.has(first)) return { key: `${host}/${first}`, hasAccount: true };
  if (host === "reddit.com" && first === "r" && segs[1]) return { key: `${host}/r/${segs[1]}`, hasAccount: true };
  return plain;
}

function workReason(p) {
  const { u, host, path } = p;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost")) return "local server";
  for (const [re, why] of WORK_HOSTS) if (re.test(host)) return why;
  if (host === "github.com" && /^\/(notifications|pulls|issues)(\/|$)/.test(path)) return "GitHub work list";
  if (/^google\.[a-z.]+$/.test(host) && path === "/search") return "search results";
  if (host === "bing.com" && path === "/search") return "search results";
  if (host === "duckduckgo.com" && u.searchParams.has("q")) return "search results";
  if (AUTH_SEGMENTS.test(path)) return "login page";
  return null;
}

export function classify(url) {
  const p = parse(url);
  const site = siteOf(url);
  if (!p) return { group: "other", reason: "", mixed: false, site };
  const work = workReason(p);
  if (work) return { group: "work", reason: work, mixed: false, site };

  const mixed = MIXED.some((re) => re.test(p.host));
  if (p.host === "youtube.com" && p.path === "/playlist") return { group: "suggested", reason: "playlist", mixed, site };
  if (/\.pdf$/i.test(p.path)) return mixed ? { group: "call", reason: "PDF on mixed site", mixed, site } : { group: "suggested", reason: "PDF", mixed, site };
  if (p.host === "arxiv.org" || p.host.endsWith(".arxiv.org")) return { group: "suggested", reason: "arXiv paper", mixed, site };
  if (mixed) return { group: "call", reason: "could be either", mixed, site };
  if (LEARNING_PATH.test(p.path)) return { group: "suggested", reason: "article / docs", mixed, site };
  return { group: "other", reason: "", mixed, site };
}
