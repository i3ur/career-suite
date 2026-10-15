import {
  DEFAULT_SERVER, checkHealth, defaultSelection, findItems, inboxText,
  normalizeServer, parseTags, saveTab, savableTabs,
} from "./api.js";

const $ = (id) => document.getElementById(id);
const state = { base: DEFAULT_SERVER, online: false, mode: "tab", tabs: [], saved: new Map(), selected: new Set() };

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
  state.selected = new Set(defaultSelection(state.tabs, new Set(state.saved.keys())));
  render();
}

function setBadge(li, kind, text) {
  let el = li.querySelector(".tag");
  if (!el) { el = document.createElement("span"); li.append(el); }
  el.className = `tag ${kind}`;
  el.textContent = text;
}

function render() {
  const list = $("tabs");
  list.replaceChildren();
  $("empty").hidden = state.tabs.length > 0;
  for (const t of state.tabs) {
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
    li.dataset.url = t.url;
    li.append(cb, body);
    if (state.saved.has(t.url)) {
      li.classList.add("disabled");
      setBadge(li, "exists", `in library: ${state.saved.get(t.url)}`);
    }
    list.append(li);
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
  for (const t of chosen) {
    const li = [...$("tabs").children].find((el) => el.dataset.url === t.url);
    const r = await saveTab(state.base, t, opts);
    counts[r.kind]++;
    if (r.kind === "saved") setBadge(li, "saved", `saved: ${r.id}`);
    else if (r.kind === "exists") setBadge(li, "exists", `already in library: ${r.id}`);
    else setBadge(li, "error", `error: ${r.message}`);
    li.querySelector("input").disabled = true;
  }
  $("status").textContent = `${counts.saved} saved, ${counts.exists} already there, ${counts.error} failed`;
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
  state.online = await checkHealth(state.base);
  $("mode-tab").addEventListener("click", () => setMode("tab"));
  $("mode-window").addEventListener("click", () => setMode("window"));
  $("save").addEventListener("click", save);
  $("copy").addEventListener("click", copy);
  $("open-options").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  await loadTabs();
}

init();
