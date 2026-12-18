// The home server listens on 127.0.0.1:5170 (home/src/server/main.ts).
const PORT = "5170";
const HOME = `http://127.0.0.1:${PORT}/`;
// The native host that runs `npm start` (host/host.mjs, set up by `npm run extension:install`).
const HOST = "career_suite.home";

const status = document.getElementById("status");
const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");

function show(kind, html) {
  status.className = kind;
  status.innerHTML = html;
}

function showRunning() {
  show("ok", "● Server is running");
  startButton.hidden = true;
  stopButton.hidden = false;
}

function showStopped() {
  show("bad", "● Server is stopped");
  startButton.hidden = false;
  stopButton.hidden = true;
}

async function isRunning(timeout = 1500) {
  try {
    await fetch(HOME, { signal: AbortSignal.timeout(timeout) });
    return true;
  } catch {
    return false;
  }
}

/** Check every 250 ms until the server is `running` or not; false after `seconds`. */
async function waitUntil(running, seconds) {
  for (let i = 0; i < seconds * 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if ((await isRunning(500)) === running) return true;
  }
  return false;
}

isRunning().then((running) => (running ? showRunning() : showStopped()));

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

startButton.onclick = async () => {
  startButton.disabled = true;
  show("", "Starting…");
  try {
    const answer = await chrome.runtime.sendNativeMessage(HOST, { action: "start" });
    if (!answer?.ok) throw new Error(answer?.error ?? "no answer");
    if (await waitUntil(true, 30)) showRunning();
    else show("bad", "● Server did not start. See <code>.run/home-extension.log</code>.");
  } catch (error) {
    const notInstalled = /not found|forbidden/i.test(error.message);
    show("bad", notInstalled ? "● Run <code>npm run extension:install</code> once, then reload the extension." : `● Could not start the server: ${error.message}`);
  }
  startButton.disabled = false;
};

// Stops the home screen and every tool it started, like `npm run stop`.
stopButton.onclick = async () => {
  stopButton.disabled = true;
  show("", "Stopping…");
  try {
    const res = await fetch(`${HOME}api/stop`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json()).error);
    if (await waitUntil(false, 5)) showStopped();
    else show("bad", "● Server is still running. Stop it with <code>npm run stop</code>.");
  } catch (error) {
    show("bad", `● Could not stop the server: ${error.message}`);
  }
  stopButton.disabled = false;
};
