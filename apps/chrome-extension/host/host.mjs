// Chrome native messaging host: the extension's Start button sends {"action":"start"},
// and this runs `npm start -- --no-open` in the repo, detached, so the server outlives it.
// Chrome runs it through the wrapper that install.mjs writes. It can do nothing else.
import { mkdirSync, openSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");

// Chrome's protocol: each message is a 4-byte length (native byte order) and JSON.
function reply(message) {
  const body = Buffer.from(JSON.stringify(message));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([length, body]), () => process.exit(0));
}

function readMessage() {
  return new Promise((resolve, reject) => {
    let input = Buffer.alloc(0);
    process.stdin.on("data", (chunk) => {
      input = Buffer.concat([input, chunk]);
      if (input.length >= 4 && input.length >= 4 + input.readUInt32LE(0)) {
        resolve(JSON.parse(input.subarray(4, 4 + input.readUInt32LE(0)).toString("utf8")));
      }
    });
    process.stdin.on("end", () => reject(new Error("no message")));
  });
}

function start() {
  const runDir = join(REPO, ".run");
  mkdirSync(runDir, { recursive: true });
  const log = openSync(join(runDir, "home-extension.log"), "a");
  const child = spawn("npm", ["start", "--", "--no-open"], { cwd: REPO, detached: true, stdio: ["ignore", log, log] });
  child.unref();
  return child.pid;
}

try {
  const message = await readMessage();
  if (message?.action !== "start") reply({ ok: false, error: `unknown action: ${message?.action}` });
  else reply({ ok: true, pid: start() });
} catch (error) {
  reply({ ok: false, error: error.message });
}
