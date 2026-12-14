import {
  DEFAULT_SERVER, checkHealth, findItems, inboxText,
  normalizeServer, parseTags, saveTab, savableTabs,
} from "./api.js";
import { classifyTab, initialSelection, recordAll } from "./learning.js";

const $ = (id) => document.getElementById(id);
const state = { base: DEFAULT_SERVER, online: false, mode: "tab", tabs: [], saved: new Map(), selected: new Set(), info: new Map(), stats: {} };

const GROUP_TITLES = { call: "Your call", suggested: "Suggested", other: "Other", work: "Work / app" };
const GROUP_ORDER = ["call", "suggested", "other", "work"];

async function loadServer() {
  const { server } = await chrome.storage.sync.get("server");
  return normalizeServer(server);
}

async function loadTabs() {
  const query = state.mode === "tab" ? { active: true, currentWindow: true } : { currentWindow: true };
  const tabs = await chrome.tabs.query(query);
  state.tabs = savableTabs(tabs);
  state.saved = new Map();
  if (state.online) {
    await Promise.all(state.tabs.map(async (t) => {
      const items = await findItems(state.base, t.url);
      if (items.length) state.saved.set(t.url, items[0].meta.id);
    }));
  }
  state.info = new Map(state.tabs.map((t) => [t.url, classifyTab(t.url, state.stats)]));
  // Both modes: tick only what looks like learning material and is not in the library yet.
  state.selected = new Set(initialSelection(state.tabs, state.saved, state.info));
  render();
}

function setBadge(li, kind, text) {
  let el = li.querySelector(".tag");
  if (!el) { el = document.createElement("span"); li.append(el); }
  el.className = `tag ${kind}`;
  el.textContent = text;
}

function makeRow(t) {
  const li = document.createElement("li");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = state.selected.has(t.url);
  cb.addEventListener("change", () => {
    cb.checked ? state.selected.add(t.url) : state.selected.delete(t.url);
    updateButtons();
  });
  const body = document.createElement("div");
  body.className = "body";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = t.title || t.url;
  const url = document.createElement("div");
  url.className = "url";
  url.textContent = t.url;
  body.append(title, url);
  // Window mode shows the group as a heading; "This tab" mode names it in the reason.
  const info = state.info.get(t.url);
  const reason = state.mode === "window" ? info?.reason
    : info && [GROUP_TITLES[info.group], info.reason].filter(Boolean).join(": ");
  if (reason) {
    const r = document.createElement("div");
    r.className = "reason";
    r.textContent = reason;
    body.append(r);
  }
  li.dataset.url = t.url;
  li.append(cb, body);
  if (state.saved.has(t.url)) {
    li.classList.add("disabled");
    setBadge(li, "exists", `in library: ${state.saved.get(t.url)}`);
  }
  return li;
}

function render() {
  const root = $("tabs");
  root.replaceChildren();
  $("empty").hidden = state.tabs.length > 0;
  const groups = state.mode === "tab"
    ? [[null, state.tabs]]
    : GROUP_ORDER.map((g) => [g, state.tabs.filter((t) => state.info.get(t.url).group === g)]).filter(([, ts]) => ts.length);
  for (const [g, ts] of groups) {
    const ul = document.createElement("ul");
    ts.forEach((t) => ul.append(makeRow(t)));
    if (g === null) { root.append(ul); continue; }
    const det = document.createElement("details");
    det.className = `group ${g}`;
    det.open = g !== "work";
    const sum = document.createElement("summary");
    sum.textContent = `${GROUP_TITLES[g]} (${ts.length})`;
    det.append(sum, ul);
    root.append(det);
  }
  $("offline").hidden = state.online;
  $("save").hidden = !state.online;
  $("copy").hidden = state.online;
  updateButtons();
}

function updateButtons() {
  const n = state.selected.size;
  $("save").disabled = n === 0;
  $("copy").disabled = n === 0;
  $("save").textContent = n > 1 ? `Save ${n} tabs` : "Save";
}

async function save() {
  const opts = { priority: $("priority").value, tags: parseTags($("tags").value) };
  const chosen = state.tabs.filter((t) => state.selected.has(t.url));
  $("save").disabled = true;
  $("status").textContent = "Saving…";
  const counts = { saved: 0, exists: 0, error: 0 };
  const failed = new Set();
  for (const t of chosen) {
    const li = $("tabs").querySelector(`li[data-url="${CSS.escape(t.url)}"]`);
    const r = await saveTab(state.base, t, opts);
    counts[r.kind]++;
    if (r.kind === "error") failed.add(t.url);
    if (r.kind === "saved") setBadge(li, "saved", `saved: ${r.id}`);
    else if (r.kind === "exists") setBadge(li, "exists", `already in library: ${r.id}`);
    else setBadge(li, "error", `error: ${r.message}`);
    li.querySelector("input").disabled = true;
  }
  if (state.mode === "window") await learn(chosen, failed);
  $("status").textContent = `${counts.saved} saved, ${counts.exists} already there, ${counts.error} failed`;
}

/** Remember per site whether each shown tab was saved (window mode only). */
async function learn(chosen, failed) {
  const observations = state.tabs
    .filter((t) => !state.saved.has(t.url) && !failed.has(t.url))
    .map((t) => ({ key: state.info.get(t.url).siteKey, saved: chosen.includes(t) }));
  state.stats = recordAll(state.stats, observations);
  try { await chrome.storage.local.set({ siteStats: state.stats }); } catch {}
}

async function copy() {
  const urls = state.tabs.filter((t) => state.selected.has(t.url)).map((t) => t.url);
  const text = inboxText(urls);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) { $("status").textContent = "Copy failed"; return; }
  }
  $("status").textContent = `Copied ${urls.length} URL${urls.length === 1 ? "" : "s"}`;
}

function setMode(mode) {
  state.mode = mode;
  $("mode-tab").classList.toggle("active", mode === "tab");
  $("mode-window").classList.toggle("active", mode === "window");
  $("status").textContent = "";
  loadTabs();
}

async function init() {
  state.base = await loadServer();
  try { state.stats = (await chrome.storage.local.get("siteStats")).siteStats ?? {}; } catch {}
  state.online = await checkHealth(state.base);
  $("mode-tab").addEventListener("click", () => setMode("tab"));
  $("mode-window").addEventListener("click", () => setMode("window"));
  $("save").addEventListener("click", save);
  $("copy").addEventListener("click", copy);
  $("open-options").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  await loadTabs();
}

init();
