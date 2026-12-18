// The home server listens on 127.0.0.1:5170 (home/src/server/main.ts).
const PORT = "5170";
const HOME = `http://127.0.0.1:${PORT}/`;

const status = document.getElementById("status");
const stopButton = document.getElementById("stop");

function show(kind, html) {
  status.className = kind;
  status.innerHTML = html;
}

function showStopped() {
  show("bad", "● Server is stopped. Start it with <code>npm start</code>.");
  stopButton.hidden = true;
}

fetch(HOME, { signal: AbortSignal.timeout(1500) })
  .then(() => {
    show("ok", "● Server is running");
    stopButton.hidden = false;
  })
  .catch(showStopped);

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

// Stops the home screen and every tool it started, like `npm run stop`.
stopButton.onclick = async () => {
  stopButton.disabled = true;
  show("", "Stopping…");
  try {
    const res = await fetch(`${HOME}api/stop`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json()).error);
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        await fetch(HOME, { signal: AbortSignal.timeout(500) });
      } catch {
        return showStopped();
      }
    }
    show("bad", "● Server is still running. Stop it with <code>npm run stop</code>.");
  } catch (error) {
    show("bad", `● Could not stop the server: ${error.message}`);
  }
  stopButton.disabled = false;
};
