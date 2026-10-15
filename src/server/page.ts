import { ITEM_TYPES, PRIORITIES, STATUSES } from "../core/schema.ts";
import { PAGE_STYLE } from "../site/build.ts";

const EXTRA_STYLE = String.raw`
.add { display: flex; flex-wrap: wrap; gap: .5rem; align-items: end; margin-bottom: 1.25rem; }
.add label { flex: 1 1 18rem; }
input[type=text], input[type=url], textarea { font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: .4rem .6rem; width: 100%; min-width: 0; }
textarea { min-height: 9rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88rem; }
button.primary { background: var(--accent); color: var(--bg); border-color: var(--accent); font-weight: 600; cursor: pointer; }
button { cursor: pointer; }
button[disabled] { opacity: .5; cursor: default; }
.actions { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; margin-top: .5rem; }
.actions button, .actions select { min-height: 2rem; padding: .15rem .6rem; font-size: .85rem; }
.editor { display: grid; gap: .6rem; margin-top: .6rem; padding-top: .6rem; border-top: 1px solid var(--border); }
.editor[hidden] { display: none; }
.toast { position: fixed; left: 16px; right: 16px; bottom: 16px; max-width: 40rem; margin: 0 auto; background: var(--text); color: var(--bg); padding: .6rem 1rem; border-radius: 8px; z-index: 10; }
.toast[hidden] { display: none; }
.toast.error { background: var(--today-fg); color: var(--today-bg); }
.status-pill { font-size: .75rem; color: var(--muted); }
`;

const CLIENT = String.raw`
(function () {
  "use strict";
  var C = window.CONFIG;
  var ITEMS = [];
  var drafts = {};   // id -> { tags, notes } for open editors
  var editing = {};  // id -> true
  var $ = function (id) { return document.getElementById(id); };
  var STATUS_LABEL = { "started": "Started", "on-shelf": "On the shelf", "done": "Done", "dropped": "Dropped" };
  var COLLAPSED = { "done": true, "dropped": true };
  var state = { type: "", priority: "", tags: [], q: "" };

  // Text always goes through textContent, so item data can never inject markup.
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

  function api(method, path, body) {
    var opts = { method: method, headers: {} };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) { var e = new Error(j.error || r.statusText); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    });
  }
  var toastTimer;
  function toast(msg, isError) {
    var t = $("toast");
    t.textContent = msg; t.className = "toast" + (isError ? " error" : ""); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isError ? 6000 : 2500);
  }
  function fail(e) { toast(e.message || String(e), true); }

  // ---- data
  function rank(list, v) { return list.indexOf(v); }
  var STATUS_RANK = ["started", "on-shelf", "done", "dropped"];
  function sorted() {
    return ITEMS.slice().sort(function (a, b) {
      return rank(STATUS_RANK, a.meta.status) - rank(STATUS_RANK, b.meta.status) ||
        rank(C.priorities, a.meta.priority) - rank(C.priorities, b.meta.priority) ||
        a.meta.added.localeCompare(b.meta.added) || a.meta.title.localeCompare(b.meta.title);
    });
  }
  function replace(item) {
    var at = ITEMS.findIndex(function (i) { return i.meta.id === item.meta.id; });
    if (at >= 0) ITEMS[at] = item; else ITEMS.push(item);
  }
  function load() {
    return api("GET", "/api/items").then(function (items) { ITEMS = items; renderAll(); }).catch(fail);
  }
  function patch(id, body, msg) {
    return api("PATCH", "/api/items/" + encodeURIComponent(id), body).then(function (item) {
      replace(item); renderAll(); if (msg) toast(msg);
    }).catch(fail);
  }

  // ---- filter state <-> URL hash
  function readHash() {
    var p = new URLSearchParams(location.hash.slice(1));
    state.type = C.types.indexOf(p.get("type")) >= 0 ? p.get("type") : "";
    state.priority = C.priorities.indexOf(p.get("priority")) >= 0 ? p.get("priority") : "";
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
  function active() { return !!(state.type || state.priority || state.tags.length || state.q); }
  function matches(i) {
    var m = i.meta;
    if (state.type && m.type !== state.type) return false;
    if (state.priority && m.priority !== state.priority) return false;
    if (!state.tags.every(function (t) { return m.tags.indexOf(t) >= 0; })) return false;
    if (state.q) {
      var hay = [m.title, m.author, m.summary, m.id].concat(m.tags).join("\n").toLowerCase();
      if (hay.indexOf(state.q.toLowerCase()) < 0) return false;
    }
    return true;
  }

  // ---- rendering
  function badge(p) { return el("span", { "class": "badge " + p, text: p }); }
  function hrefFor(m) {
    if (m.url && /^https?:\/\//i.test(m.url)) return m.url;
    if (m.file) return "/files/" + encodeURIComponent(m.id);
    return null;
  }
  function titleNode(m) {
    var href = hrefFor(m);
    return href ? el("a", { "class": "title", href: href, target: "_blank", rel: "noopener", text: m.title })
                : el("span", { "class": "title", text: m.title });
  }

  function button(label, onclick, cls) {
    var b = el("button", { type: "button", "class": cls || "", text: label });
    b.addEventListener("click", onclick);
    return b;
  }

  function statusButtons(m) {
    var defs = { "started": ["Start", "started"], "done": ["Done", "done"], "dropped": ["Drop", "dropped"], "on-shelf": ["Shelve", "on-shelf"] };
    return Object.keys(defs).filter(function (s) { return s !== m.status; }).map(function (s) {
      return button(defs[s][0], function () { patch(m.id, { status: s }, m.title + " → " + s); });
    });
  }

  function editorNode(i) {
    var m = i.meta;
    var d = drafts[m.id] || (drafts[m.id] = { tags: m.tags.join(", "), notes: i.notes });
    var tags = el("input", { type: "text", id: "tags-" + m.id, value: d.tags, autocomplete: "off" });
    var notes = el("textarea", { id: "notes-" + m.id, "aria-label": "Notes (Markdown)" });
    notes.value = d.notes;
    tags.addEventListener("input", function () { d.tags = tags.value; });
    notes.addEventListener("input", function () { d.notes = notes.value; });
    var save = button("Save", function () {
      var list = d.tags.split(",").map(function (t) { return t.trim().toLowerCase().replace(/\s+/g, "-"); }).filter(Boolean);
      patch(m.id, { tags: list, notes: d.notes }, "Saved " + m.id).then(function () { delete drafts[m.id]; editing[m.id] = false; renderAll(); });
    }, "primary");
    var cancel = button("Cancel", function () { delete drafts[m.id]; editing[m.id] = false; renderAll(); });
    return el("div", { "class": "editor" }, [
      el("label", { "for": "tags-" + m.id, text: "Tags (comma-separated)" }), tags,
      el("label", { "for": "notes-" + m.id, text: "Notes (Markdown)" }), notes,
      el("div", { "class": "actions" }, [save, cancel])
    ]);
  }

  function itemNode(i) {
    var m = i.meta;
    var head = el("div", { "class": "head" }, [titleNode(m), badge(m.priority), el("span", { "class": "type", text: m.type })]);
    var meta = el("div", { "class": "meta" });
    if (m.author) meta.appendChild(el("span", { text: m.author }));
    m.tags.forEach(function (t) { meta.appendChild(el("span", { "class": "tag", text: "#" + t })); });
    meta.appendChild(el("span", { "class": "id", text: m.id }));
    var kids = [head, meta];
    if (m.summary) kids.push(el("p", { "class": "summary", text: m.summary }));

    var prio = el("select", { "aria-label": "Priority of " + m.title });
    C.priorities.forEach(function (p) { var o = el("option", { value: p, text: p }); if (p === m.priority) o.selected = true; prio.appendChild(o); });
    prio.addEventListener("change", function () { patch(m.id, { priority: prio.value }, m.id + " priority → " + prio.value); });
    var actions = statusButtons(m).concat([prio, button(editing[m.id] ? "Close" : "Edit", function () {
      editing[m.id] = !editing[m.id]; if (!editing[m.id]) delete drafts[m.id]; renderAll();
    })]);
    kids.push(el("div", { "class": "actions" }, actions));
    if (editing[m.id]) kids.push(editorNode(i));
    return el("li", { "class": "item", "data-id": m.id }, kids);
  }

  function renderStats() {
    var box = $("stats"); box.textContent = "";
    var month = new Date().toISOString().slice(0, 7);
    var started = ITEMS.filter(function (i) { return i.meta.status === "started"; }).length;
    var done = ITEMS.filter(function (i) { return i.meta.status === "done" && (i.meta.finished || "").slice(0, 7) === month; }).length;
    [["total", ITEMS.length], ["started", started], ["done this month", done]].forEach(function (x) {
      box.appendChild(el("li", {}, [el("strong", { text: String(x[1]) }), document.createTextNode(" " + x[0])]));
    });
  }

  function renderNext() {
    var list = $("next-list"); list.textContent = "";
    var next = sorted().filter(function (i) {
      return (i.meta.status === "started" || i.meta.status === "on-shelf") && (i.meta.priority === "today" || i.meta.priority === "next");
    }).sort(function (a, b) { return rank(C.priorities, a.meta.priority) - rank(C.priorities, b.meta.priority); }).slice(0, 5);
    next.forEach(function (i) { list.appendChild(el("li", {}, [titleNode(i.meta), badge(i.meta.priority), el("span", { "class": "type", text: i.meta.type })])); });
    $("next").hidden = !next.length;
  }

  function renderGroups() {
    var shown = sorted().filter(matches);
    var root = $("groups");
    var openState = {};
    Array.prototype.forEach.call(root.querySelectorAll("details"), function (d) { openState[d.getAttribute("data-status")] = d.open; });
    var scroll = window.scrollY;
    root.textContent = "";
    STATUS_RANK.forEach(function (status) {
      var inGroup = shown.filter(function (i) { return i.meta.status === status; });
      if (!inGroup.length && active()) return;
      var summary = el("summary", {}, [el("h2", { text: STATUS_LABEL[status] }), el("span", { "class": "count", text: String(inGroup.length) })]);
      var ul = el("ul", { "class": "items" });
      inGroup.forEach(function (i) { ul.appendChild(itemNode(i)); });
      if (!inGroup.length) ul.appendChild(el("li", { "class": "empty", text: "Nothing here." }));
      var d = el("details", { "class": "group", "data-status": status }, [summary, ul]);
      d.open = status in openState ? openState[status] : (!COLLAPSED[status] || (active() && inGroup.length > 0));
      root.appendChild(d);
    });
    if (!ITEMS.length) root.appendChild(el("p", { "class": "empty", text: "The library is empty. Add a URL above." }));
    else if (!shown.length) root.insertBefore(el("p", { "class": "empty", text: "No items match these filters." }), root.firstChild);
    $("live").textContent = shown.length + " of " + ITEMS.length + " items shown";
    window.scrollTo(0, scroll);
  }

  function renderTagChips() {
    var counts = {};
    ITEMS.forEach(function (i) { i.meta.tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var box = $("tags"); box.textContent = "";
    var tags = Object.keys(counts).sort();
    box.hidden = !tags.length;
    if (!tags.length) return;
    box.appendChild(el("legend", { text: "Tags" }));
    tags.forEach(function (t) {
      var b = el("button", { type: "button", "class": "chip", "aria-pressed": String(state.tags.indexOf(t) >= 0), "data-tag": t, text: t + " " + counts[t] });
      b.addEventListener("click", function () {
        var at = state.tags.indexOf(t);
        if (at >= 0) state.tags.splice(at, 1); else state.tags.push(t);
        update();
      });
      box.appendChild(b);
    });
  }

  function renderAll() { renderStats(); renderNext(); renderTagChips(); syncControls(); renderGroups(); }
  function syncControls() {
    $("type").value = state.type; $("priority").value = state.priority;
    if ($("q").value !== state.q) $("q").value = state.q;
  }
  function update() { writeHash(); renderTagChips(); syncControls(); renderGroups(); }

  function fillSelect(id, label, values) {
    var sel = $(id);
    sel.appendChild(el("option", { value: "", text: "All " + label }));
    values.forEach(function (v) { sel.appendChild(el("option", { value: v, text: v })); });
    sel.addEventListener("change", function () { state[id] = sel.value; update(); });
  }
  fillSelect("type", "types", C.types);
  fillSelect("priority", "priorities", C.priorities);
  $("q").addEventListener("input", function () { state.q = $("q").value.trim(); update(); });
  $("clear").addEventListener("click", function () { state.type = state.priority = state.q = ""; state.tags = []; update(); });
  window.addEventListener("hashchange", function () { readHash(); update(); });

  $("add-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var input = $("add-url"), btn = $("add-btn"), source = input.value.trim();
    if (!source) return;
    btn.disabled = true; btn.textContent = "Adding…";
    api("POST", "/api/items", { source: source }).then(function (item) {
      replace(item); input.value = ""; renderAll(); toast("Added " + item.meta.title);
    }).catch(function (e) {
      if (e.status === 409) toast("Already tracked as " + e.body.id, true); else fail(e);
    }).then(function () { btn.disabled = false; btn.textContent = "Add"; });
  });

  readHash();
  load();
})();
`;

/** The interactive page. Everything dynamic comes from /api at runtime. */
export function renderApp(): string {
  const config = JSON.stringify({ types: ITEM_TYPES, priorities: PRIORITIES, statuses: STATUSES });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Learning library</title>
<style>
${PAGE_STYLE}
${EXTRA_STYLE}
</style>
</head>
<body>
<main>
  <header>
    <h1>Learning library</h1>
    <ul class="stats" id="stats"></ul>
  </header>
  <noscript><p>This page needs JavaScript to show the library.</p></noscript>
  <form class="add" id="add-form" aria-label="Add a URL">
    <label>Add URL<input type="url" id="add-url" required autocomplete="off" placeholder="https://example.com/article"></label>
    <button type="submit" class="primary" id="add-btn">Add</button>
  </form>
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
<div class="toast" id="toast" role="status" hidden></div>
<script>window.CONFIG = ${config.replace(/</g, "\\u003c")};</script>
<script>${CLIENT}</script>
</body>
</html>
`;
}
