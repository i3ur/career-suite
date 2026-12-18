/**
 * `npm start`: serves the home screen at http://127.0.0.1:5170 and opens it.
 * One process: a small JSON API under /api (the CV app's under /api/cv, the
 * Evidence Bank's under /api/bank, Gap Checker's under /api/gap), and Vite for
 * the pages: home at /, CV at /cv, Evidence Bank at /bank, Gap Checker at /gap (it reloads
 * the page when you change its code). `npm start` runs it under `tsx watch`,
 * which restarts it when server code changes (SIGTERM): tools it started keep
 * running through a restart. Ctrl-C (SIGINT), a closed terminal (SIGHUP),
 * `npm run stop` or POST /api/stop stop it and every tool it started. Flags: --port N, --no-open.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer as createViteServer } from "vite";
import { handleCvApi } from "@career/cv";
import { handleBankApi } from "@career/evidence-bank";
import { handleGapApi } from "@career/gap-checker-app";
import { HOME_PID_FILE, type HomePidFile } from "./home-pid.ts";
import { ProcessManager, ToolError } from "./processes.ts";
import { summary } from "./summary.ts";

export const DEFAULT_PORT = 5170;
const HOST = "127.0.0.1";
const HOME_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  spawn(command, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

/** A page of this server or a Chrome extension: a website can't send either Origin. */
function fromHomeOrExtension(req: IncomingMessage, origin: string): boolean {
  const from = req.headers.origin ?? "";
  return from === origin || /^chrome-extension:\/\/[a-p]{32}$/.test(from);
}

/** `npm start` runs this file under `tsx watch`: true when that is the parent process. */
function parentIsWatcher(): boolean {
  if (process.platform === "win32") return false;
  try {
    const command = execFileSync("ps", ["-o", "command=", "-p", String(process.ppid)], { encoding: "utf8" });
    return /\btsx\b.*\swatch\s/.test(command);
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { port: { type: "string" }, "no-open": { type: "boolean" } },
  });
  const port = values.port ? Number(values.port) : DEFAULT_PORT;
  const origin = `http://${HOST}:${port}`;
  const processes = new ProcessManager();

  async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", origin).pathname;
    if (req.method === "GET" && path === "/api/summary") return sendJson(res, 200, await summary(processes));

    if (path.startsWith("/api/cv/")) {
      // Saving a job or running a check writes to the data folder: only from this page.
      if (req.method !== "GET" && req.headers.origin !== origin) return sendJson(res, 403, { error: "requests must come from the home screen" });
      await handleCvApi(req, res, path);
      return;
    }

    if (path.startsWith("/api/bank/")) {
      // Editing or deleting a Claim writes to the bank: only from this page.
      if (req.method !== "GET" && req.headers.origin !== origin) return sendJson(res, 403, { error: "requests must come from the home screen" });
      await handleBankApi(req, res, path);
      return;
    }

    if (path.startsWith("/api/gap/")) {
      // A gap check runs a model on your bank: only from this page.
      if (req.method !== "GET" && req.headers.origin !== origin) return sendJson(res, 403, { error: "requests must come from the home screen" });
      await handleGapApi(req, res, path);
      return;
    }

    const log = path.match(/^\/api\/tools\/([a-z-]+)\/log$/);
    if (req.method === "GET" && log) {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(processes.log(log[1]!) || "No log yet: the home screen hasn't started this tool.\n");
      return;
    }

    if (req.method === "POST" && path === "/api/stop") {
      // The home screen or the Career Suite Chrome extension (apps/chrome-extension), never a website.
      if (!fromHomeOrExtension(req, origin)) return sendJson(res, 403, { error: "requests must come from the home screen" });
      sendJson(res, 202, { stopping: true });
      res.on("finish", () => void stop(true, { watcher: true }));
      return;
    }

    const action = path.match(/^\/api\/tools\/([a-z-]+)\/(start|stop)$/);
    if (req.method === "POST" && action) {
      // Only this page may start or stop things, never another website open in the browser.
      if (req.headers.origin !== origin) return sendJson(res, 403, { error: "requests must come from the home screen" });
      const [, id, verb] = action;
      const status = verb === "start" ? await processes.start(id!) : await processes.stop(id!);
      return sendJson(res, 200, status);
    }
    sendJson(res, 404, { error: `no such endpoint: ${req.method} ${path}` });
  }

  const vite = await createViteServer({
    root: HOME_ROOT,
    configFile: false,
    appType: "spa",
    logLevel: "warn",
    server: { middlewareMode: true },
  });

  const server = createHttpServer((req, res) => {
    if (req.url?.startsWith("/api/")) {
      handleApi(req, res).catch((error: Error) =>
        sendJson(res, error instanceof ToolError ? 409 : 500, { error: error.message }),
      );
      return;
    }
    vite.middlewares(req, res);
  });

  // A fit check (CV app) takes a minute or two; Node's default is 5 minutes, keep room.
  server.requestTimeout = 10 * 60 * 1000;

  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is busy: is the home screen already running? npm run status shows it.` : error.message);
    process.exit(1);
  });

  const pidFile = join(processes.runDir, HOME_PID_FILE);
  // Under `tsx watch` the parent stays the same across restarts: open the browser only on the first run.
  let previous: Partial<HomePidFile> = {};
  try {
    previous = JSON.parse(readFileSync(pidFile, "utf8")) as HomePidFile;
  } catch {
    // first run
  }
  const restarted = previous.parentPid === process.ppid;

  server.listen(port, HOST, () => {
    const url = `${origin}/`;
    mkdirSync(processes.runDir, { recursive: true });
    const file: HomePidFile = { pid: process.pid, parentPid: process.ppid, url, startedAt: new Date().toISOString() };
    writeFileSync(pidFile, JSON.stringify(file) + "\n");
    if (restarted) {
      console.log(`Restarted after a code change: ${url}`);
      return;
    }
    console.log(`Career suite home: ${url}`);
    console.log(`Restarts by itself when server code changes. Ctrl-C stops it and every tool it started. Logs: ${processes.runDir}`);
    if (!values["no-open"]) openBrowser(url);
  });

  let stopping = false;
  /**
   * `all`: stop the tools too and forget this run; otherwise only this process ends (a restart).
   * `watcher`: also stop `tsx watch`, or it would start the home screen again on the next code change.
   */
  const stop = async (all: boolean, { watcher = false } = {}) => {
    if (stopping) return;
    stopping = true;
    if (all) {
      const stopped = await processes.stopManaged();
      if (stopped.length) console.log(`Stopped ${stopped.join(", ")}`);
      rmSync(pidFile, { force: true });
    }
    // The watcher sends us SIGTERM as it exits: `stopping` makes that a no-op.
    if (watcher && parentIsWatcher()) process.kill(process.ppid, "SIGTERM");
    server.close();
    await vite.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop(true));
  process.on("SIGHUP", () => void stop(true));
  process.on("SIGTERM", () => void stop(false));
}

await main();
