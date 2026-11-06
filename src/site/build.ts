import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { nextUp, sortItems } from "../core/query.ts";
import { ITEM_TYPES, PRIORITIES, STATUSES, type Item } from "../core/schema.ts";
import { computeStats } from "../core/stats.ts";
import type { Store } from "../core/store.ts";

/** What the page needs per item (notes stay out of the page). */
export interface SiteItem {
  id: string;
  type: string;
  title: string;
  author: string | null;
  /** Where the title links to: the item's http(s) URL, or a path to its local file relative to the page. */
  href: string | null;
  status: string;
  priority: string;
  tags: string[];
  summary: string | null;
}

function hrefFor(item: Item, store: Store, outDir: string): string | null {
  const { url, file } = item.meta;
  if (url && /^https?:\/\//i.test(url)) return url;
  if (file) {
    const rel = relative(resolve(outDir), resolve(store.filesRoot, file));
    return rel.split(sep).map(encodeURIComponent).join("/");
  }
  return null;
}

function toSiteItem(item: Item, store: Store, outDir: string): SiteItem {
  const m = item.meta;
  return {
    id: m.id,
    type: m.type,
    title: m.title,
    author: m.author,
    href: hrefFor(item, store, outDir),
    status: m.status,
    priority: m.priority,
    tags: m.tags,
    summary: m.summary,
  };
}

/** JSON that is safe inside a <script> element: `<` can never start a closing tag or comment. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replaceAll(String.fromCharCode(0x2028), "\\u2028")
    .replaceAll(String.fromCharCode(0x2029), "\\u2029");
}

/** Writes outDir/index.html and returns its path plus the number of items on it. */
export function buildSite(store: Store, outDir: string, now = new Date()): { path: string; count: number } {
  const { items } = store.loadAll();
  const sorted = sortItems(items);
  const stats = computeStats(items, now);
  const data = {
    items: sorted.map((i) => toSiteItem(i, store, outDir)),
    nextUp: nextUp(items).map((i) => i.meta.id),
    stats: { total: stats.total, started: stats.byStatus.started, doneThisMonth: stats.doneThisMonth },
    types: ITEM_TYPES,
    priorities: PRIORITIES,
    statuses: STATUSES,
  };
  const html = PAGE.replace("/*DATA*/null", () => scriptJson(data));
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, "index.html");
  writeFileSync(path, html);
  return { path, count: items.length };
}

/** Shared with `learn serve`, which renders the same look. */
export const PAGE_STYLE = String.raw`:root {
  color-scheme: light dark;
  --bg: #f7f6f2; --surface: #ffffff; --text: #1d2125; --muted: #5a626b; --border: #dcd9d0;
  --accent: #2456a6; --focus: #1b5fd6;
  --today-bg: #fde4dc; --today-fg: #8a2a10;
  --next-bg: #dfe9fb; --next-fg: #1b3f85;
  --someday-bg: #e8e6df; --someday-fg: #4a4f55;
  --note-bg: #f6ecc6; --note-fg: #6b5410;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #15171a; --surface: #1e2125; --text: #e6e8ea; --muted: #a2a9b0; --border: #33383e;
    --accent: #8db4f2; --focus: #8db4f2;
    --today-bg: #4a2418; --today-fg: #ffc2ae;
    --next-bg: #1d3358; --next-fg: #b8d0fa;
    --someday-bg: #2c3035; --someday-fg: #bcc2c8;
    --note-bg: #463a14; --note-fg: #f0dc9a;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 56rem; margin: 0 auto; padding: 1.5rem 16px 4rem; }
h1 { font-size: 1.6rem; margin: 0 0 .25rem; }
h2 { font-size: 1.05rem; margin: 0; }
a { color: var(--accent); }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; border-radius: 3px; }
.stats { display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; color: var(--muted); margin: 0 0 1.25rem; padding: 0; list-style: none; }
.stats strong { color: var(--text); font-size: 1.15rem; }
.next { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: .75rem 1rem; margin-bottom: 1.25rem; }
.next ol { margin: .5rem 0 0; padding: 0; list-style: none; display: grid; gap: .4rem; }
.next li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .6rem; }
.filters { display: grid; gap: .75rem; margin-bottom: 1.25rem; }
.row-controls { display: flex; flex-wrap: wrap; gap: .75rem; align-items: end; }
label { display: grid; gap: .2rem; font-size: .85rem; color: var(--muted); }
select, input[type=search], button { font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: .4rem .6rem; min-height: 2.4rem; }
input[type=search] { width: 100%; min-width: 0; }
.search { flex: 1 1 14rem; }
.chips { display: flex; flex-wrap: wrap; gap: .4rem; border: 0; padding: 0; margin: 0; }
.chips legend { font-size: .85rem; color: var(--muted); padding: 0; margin-bottom: .3rem; }
.chip { font-size: .85rem; padding: .15rem .65rem; min-height: 2rem; border-radius: 999px; cursor: pointer; }
.chip[aria-pressed=true] { background: var(--accent); color: var(--bg); border-color: var(--accent); }
details.group { margin-bottom: 1rem; }
details.group > summary { cursor: pointer; padding: .4rem 0; display: flex; gap: .5rem; align-items: baseline; }
details.group > summary .count { color: var(--muted); font-size: .9rem; }
ul.items { list-style: none; margin: .25rem 0 0; padding: 0; display: grid; gap: .5rem; }
.item { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: .65rem .9rem; min-width: 0; }
.item .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .6rem; }
.title { font-weight: 600; overflow-wrap: anywhere; }
.meta { display: flex; flex-wrap: wrap; gap: .25rem .75rem; font-size: .85rem; color: var(--muted); margin-top: .15rem; }
.summary { color: var(--muted); font-size: .92rem; margin: .3rem 0 0; overflow-wrap: anywhere; }
.badge { font-size: .75rem; font-weight: 600; padding: .05rem .5rem; border-radius: 999px; text-transform: lowercase; }
.badge.today { background: var(--today-bg); color: var(--today-fg); }
.badge.next { background: var(--next-bg); color: var(--next-fg); }
.badge.someday { background: var(--someday-bg); color: var(--someday-fg); }
.badge.note { background: var(--note-bg); color: var(--note-fg); }
.type { font-size: .8rem; color: var(--muted); border: 1px solid var(--border); border-radius: 4px; padding: 0 .35rem; }
.id { font: .75rem ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); }
.tag { color: var(--muted); }
.empty { color: var(--muted); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Learning library</title>
<style>
${PAGE_STYLE}</style>
</head>
<body>
<main>
  <header>
    <h1>Learning library</h1>
    <ul class="stats" id="stats"></ul>
  </header>
  <noscript><p>This page needs JavaScript to show the library.</p></noscript>
  <section class="next" id="next" aria-labelledby="next-h" hidden>
    <h2 id="next-h">Next up</h2>
    <ol id="next-list"></ol>
  </section>
  <form class="filters" id="filters" role="search" aria-label="Filter items" onsubmit="return false">
    <div class="row-controls">
      <label class="search">Search<input type="search" id="q" autocomplete="off" placeholder="title, author, summary, tag"></label>
      <label>Type<select id="type"></select></label>
      <label>Priority<select id="priority"></select></label>
      <button type="button" id="clear">Clear filters</button>
    </div>
    <fieldset class="chips" id="tags"><legend>Tags</legend></fieldset>
  </form>
  <p class="sr" id="live" role="status" aria-live="polite"></p>
  <div id="groups"></div>
</main>
<script id="data" type="application/json">/*DATA*/null</script>
<script>
(function () {
  "use strict";
  var DATA = JSON.parse(document.getElementById("data").textContent);
  var ITEMS = DATA.items;
  var BY_ID = {};
  ITEMS.forEach(function (i) { BY_ID[i.id] = i; });
  var STATUS_LABEL = { "started": "Started", "on-shelf": "On the shelf", "done": "Done", "dropped": "Dropped" };
  var COLLAPSED = { "done": true, "dropped": true };

  // ---- tiny DOM helper: text always goes through textContent, so item data can't inject markup
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "class") node.className = attrs[k];
      else if (k === "text") node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  var $ = function (id) { return document.getElementById(id); };

  // ---- filter state <-> URL hash  (#type=book&priority=next&tag=a,b&q=text)
  var state = { type: "", priority: "", tags: [], q: "" };
  function readHash() {
    var p = new URLSearchParams(location.hash.slice(1));
    state.type = DATA.types.indexOf(p.get("type")) >= 0 ? p.get("type") : "";
    state.priority = DATA.priorities.indexOf(p.get("priority")) >= 0 ? p.get("priority") : "";
    state.tags = (p.get("tag") || "").split(",").filter(Boolean);
    state.q = p.get("q") || "";
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.type) p.set("type", state.type);
    if (state.priority) p.set("priority", state.priority);
    if (state.tags.length) p.set("tag", state.tags.join(","));
    if (state.q) p.set("q", state.q);
    var s = p.toString();
    history.replaceState(null, "", s ? "#" + s : location.pathname + location.search);
  }
  var active = function () { return !!(state.type || state.priority || state.tags.length || state.q); };

  function matches(i) {
    if (state.type && i.type !== state.type) return false;
    if (state.priority && i.priority !== state.priority) return false;
    if (!state.tags.every(function (t) { return i.tags.indexOf(t) >= 0; })) return false;
    if (state.q) {
      var q = state.q.toLowerCase();
      var hay = [i.title, i.author, i.summary, i.id].concat(i.tags).join("\n").toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }

  // ---- rendering
  function badge(p) { return el("span", { "class": "badge " + p, text: p }); }

  function itemNode(i, compact) {
    var title = i.href
      ? el("a", { "class": "title", href: i.href, text: i.title })
      : el("span", { "class": "title", text: i.title });
    var head = el("div", { "class": "head" }, [title, badge(i.priority), el("span", { "class": "type", text: i.type })]);
    if (compact) return el("li", {}, [title, badge(i.priority), el("span", { "class": "type", text: i.type })]);
    var meta = el("div", { "class": "meta" });
    if (i.author) meta.appendChild(el("span", { text: i.author }));
    i.tags.forEach(function (t) { meta.appendChild(el("span", { "class": "tag", text: "#" + t })); });
    meta.appendChild(el("span", { "class": "id", text: i.id }));
    var kids = [head, meta];
    if (i.summary) kids.push(el("p", { "class": "summary", text: i.summary }));
    return el("li", { "class": "item" }, kids);
  }

  function renderStats() {
    var s = DATA.stats, box = $("stats");
    [["total", s.total], ["started", s.started], ["done this month", s.doneThisMonth]].forEach(function (x) {
      box.appendChild(el("li", {}, [el("strong", { text: String(x[1]) }), document.createTextNode(" " + x[0])]));
    });
  }

  function renderNext() {
    var list = $("next-list");
    DATA.nextUp.forEach(function (id) { if (BY_ID[id]) list.appendChild(itemNode(BY_ID[id], true)); });
    $("next").hidden = !DATA.nextUp.length;
  }

  function renderGroups() {
    var shown = ITEMS.filter(matches);
    var root = $("groups");
    root.textContent = "";
    DATA.statuses.slice().sort(function (a, b) { return order(a) - order(b); }).forEach(function (status) {
      var inGroup = shown.filter(function (i) { return i.status === status; });
      if (!inGroup.length && active()) return;
      var summary = el("summary", {}, [el("h2", { text: STATUS_LABEL[status] }), el("span", { "class": "count", text: String(inGroup.length) })]);
      var ul = el("ul", { "class": "items" });
      inGroup.forEach(function (i) { ul.appendChild(itemNode(i, false)); });
      if (!inGroup.length) ul.appendChild(el("li", { "class": "empty", text: "Nothing here." }));
      var d = el("details", { "class": "group" }, [summary, ul]);
      // Collapsed groups open up when filtering, so matches are never hidden.
      if (!COLLAPSED[status] || (active() && inGroup.length)) d.open = true;
      root.appendChild(d);
    });
    if (!ITEMS.length) root.appendChild(el("p", { "class": "empty", text: "The library is empty. Add something with learn add." }));
    else if (!shown.length) root.insertBefore(el("p", { "class": "empty", text: "No items match these filters." }), root.firstChild);
    $("live").textContent = shown.length + " of " + ITEMS.length + " items shown";
  }
  function order(s) { return ["started", "on-shelf", "done", "dropped"].indexOf(s); }

  // ---- controls
  function fillSelect(id, label, values) {
    var sel = $(id);
    sel.appendChild(el("option", { value: "", text: "All " + label }));
    values.forEach(function (v) { sel.appendChild(el("option", { value: v, text: v })); });
    sel.addEventListener("change", function () { state[id] = sel.value; update(); });
  }

  function renderTagChips() {
    var counts = {};
    ITEMS.forEach(function (i) { i.tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var box = $("tags");
    var tags = Object.keys(counts).sort();
    if (!tags.length) { box.hidden = true; return; }
    tags.forEach(function (t) {
      var b = el("button", { type: "button", "class": "chip", "aria-pressed": "false", "data-tag": t, text: t + " " + counts[t] });
      b.addEventListener("click", function () {
        var at = state.tags.indexOf(t);
        if (at >= 0) state.tags.splice(at, 1); else state.tags.push(t);
        update();
      });
      box.appendChild(b);
    });
  }

  function syncControls() {
    $("type").value = state.type;
    $("priority").value = state.priority;
    if ($("q").value !== state.q) $("q").value = state.q;
    Array.prototype.forEach.call(document.querySelectorAll(".chip"), function (b) {
      b.setAttribute("aria-pressed", String(state.tags.indexOf(b.getAttribute("data-tag")) >= 0));
    });
  }

  function update() { writeHash(); syncControls(); renderGroups(); }

  fillSelect("type", "types", DATA.types);
  fillSelect("priority", "priorities", DATA.priorities);
  $("q").addEventListener("input", function () { state.q = $("q").value.trim(); update(); });
  $("clear").addEventListener("click", function () { state.type = state.priority = state.q = ""; state.tags = []; $("q").value = ""; update(); });
  window.addEventListener("hashchange", function () { readHash(); syncControls(); renderGroups(); });

  renderStats();
  renderNext();
  renderTagChips();
  readHash();
  syncControls();
  renderGroups();
})();
</script>
</body>
</html>
`;
