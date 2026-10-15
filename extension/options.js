import { DEFAULT_SERVER, normalizeServer } from "./api.js";
import { decide } from "./learning.js";

const input = document.getElementById("server");
const status = document.getElementById("status");

chrome.storage.sync.get("server").then(({ server }) => {
  input.value = normalizeServer(server);
});

document.getElementById("save").addEventListener("click", async () => {
  const server = normalizeServer(input.value);
  await chrome.storage.sync.set({ server });
  input.value = server;
  status.textContent = server === DEFAULT_SERVER ? "Saved (default)" : "Saved";
});

async function loadStats() {
  return (await chrome.storage.local.get("siteStats")).siteStats ?? {};
}

async function renderSites() {
  const stats = await loadStats();
  const table = document.getElementById("sites");
  table.replaceChildren();
  const keys = Object.keys(stats).sort();
  document.getElementById("no-sites").hidden = keys.length > 0;
  document.getElementById("reset-all").hidden = keys.length === 0;
  if (keys.length) {
    const head = table.insertRow();
    for (const h of ["Site", "Seen", "Saved", "Pre-tick", ""]) head.append(Object.assign(document.createElement("th"), { textContent: h }));
  }
  for (const key of keys) {
    const e = stats[key];
    const verdict = { tick: "yes", skip: "no" }[decide(e)] ?? "—";
    const row = table.insertRow();
    row.insertCell().textContent = key;
    row.insertCell().textContent = String(e.n);
    row.insertCell().textContent = `${Math.round((e.saved / e.shown) * 100)}%`;
    row.insertCell().textContent = verdict;
    const btn = Object.assign(document.createElement("button"), { textContent: "Reset", className: "small" });
    btn.addEventListener("click", async () => {
      const s = await loadStats();
      delete s[key];
      await chrome.storage.local.set({ siteStats: s });
      renderSites();
    });
    row.insertCell().append(btn);
  }
}

document.getElementById("reset-all").addEventListener("click", async () => {
  await chrome.storage.local.set({ siteStats: {} });
  renderSites();
});

renderSites();
