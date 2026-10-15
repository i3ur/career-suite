import { DEFAULT_SERVER, normalizeServer } from "./api.js";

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
