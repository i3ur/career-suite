// The home server listens on 127.0.0.1:5170 (home/src/server/main.ts).
const PORT = "5170";
const HOME = `http://127.0.0.1:${PORT}/`;

const status = document.getElementById("status");

fetch(HOME, { signal: AbortSignal.timeout(1500) })
  .then(() => show("ok", "● Server is running"))
  .catch(() => show("bad", "● Server is stopped. Start it with <code>npm start</code>."));

function show(kind, html) {
  status.className = kind;
  status.innerHTML = html;
}

// The home page can be open as 127.0.0.1 or localhost: re-use that tab.
document.getElementById("open").onclick = async () => {
  const tabs = await chrome.tabs.query({ url: ["http://127.0.0.1/*", "http://localhost/*"] });
  const tab = tabs.find((t) => new URL(t.url).port === PORT);
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: HOME });
  }
  window.close();
};
