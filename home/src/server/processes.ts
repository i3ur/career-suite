/**
 * Starts, stops and finds the tools in this repo, so the home screen is the
 * one place that shows what runs. A tool the home screen starts gets a pid file
 * and a log in career-suite/.run/; it runs in its own process group, so Stop
 * ends the whole tree (npm → tsx → node).
 */
import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { SUITE_ROOT } from "@career/core";
import { commandLine, TOOLS, type Tool, type ToolStatus } from "../products.ts";

/** Pid files and logs of everything the home screen starts. */
export const RUN_DIR = join(SUITE_ROOT, ".run");

export class ToolError extends Error {}

interface PidFile {
  pid: number;
  startedAt: string;
}

/** Whether something accepts connections on host:port. */
export function isListening(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** The process listening on a TCP port, through lsof (macOS and most Linux). */
export function pidOnPort(port: number): Promise<number | undefined> {
  return new Promise((resolve) => {
    execFile("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], (_error, stdout) => {
      const pid = Number(String(stdout).split("\n")[0]);
      resolve(Number.isInteger(pid) && pid > 0 ? pid : undefined);
    });
  });
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function expandHome(path: string): string {
  return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function signal(pid: number, group: boolean, sig: NodeJS.Signals): void {
  try {
    process.kill(group ? -pid : pid, sig);
  } catch {
    // already gone
  }
}

export interface ManagerOptions {
  runDir?: string;
  tools?: readonly Tool[];
  probe?: (host: string, port: number) => Promise<boolean>;
  findPid?: (port: number) => Promise<number | undefined>;
}

export class ProcessManager {
  readonly runDir: string;
  readonly tools: readonly Tool[];
  readonly #probe: (host: string, port: number) => Promise<boolean>;
  readonly #findPid: (port: number) => Promise<number | undefined>;

  constructor(options: ManagerOptions = {}) {
    this.runDir = options.runDir ?? RUN_DIR;
    this.tools = options.tools ?? TOOLS;
    this.#probe = options.probe ?? isListening;
    this.#findPid = options.findPid ?? pidOnPort;
  }

  tool(id: string): Tool {
    const tool = this.tools.find((candidate) => candidate.id === id);
    if (!tool) throw new ToolError(`no such tool: ${id}`);
    return tool;
  }

  pidPath(id: string): string {
    return join(this.runDir, `${id}.json`);
  }

  logPath(id: string): string {
    return join(this.runDir, `${id}.log`);
  }

  #readPid(id: string): PidFile | undefined {
    try {
      return JSON.parse(readFileSync(this.pidPath(id), "utf8")) as PidFile;
    } catch {
      return undefined;
    }
  }

  /** Last part of a tool's log, or "" when it has none. */
  log(id: string, maxBytes = 64 * 1024): string {
    const path = this.logPath(this.tool(id).id);
    if (!existsSync(path)) return "";
    const text = readFileSync(path, "utf8");
    return statSync(path).size > maxBytes ? text.slice(-maxBytes) : text;
  }

  async status(id: string): Promise<ToolStatus> {
    const tool = this.tool(id);
    const running = await this.#probe(tool.host, tool.port);
    const file = this.#readPid(tool.id);
    const managed = file !== undefined && isAlive(file.pid);
    const pid = managed ? file.pid : running ? await this.#findPid(tool.port) : undefined;
    return {
      id: tool.id,
      running,
      ...(pid !== undefined && { pid }),
      managed,
      ...(managed && { startedAt: file.startedAt }),
      ...(file !== undefined && !managed && { exited: true }),
    };
  }

  statuses(): Promise<ToolStatus[]> {
    return Promise.all(this.tools.map((tool) => this.status(tool.id)));
  }

  /** Starts a tool in the background, its output going to .run/<id>.log. */
  async start(id: string): Promise<ToolStatus> {
    const tool = this.tool(id);
    if (await this.#probe(tool.host, tool.port)) throw new ToolError(`${tool.name} is already running on port ${tool.port}`);
    const previous = this.#readPid(tool.id);
    if (previous && isAlive(previous.pid)) throw new ToolError(`${tool.name} is already starting (pid ${previous.pid})`);
    const cwd = resolve(SUITE_ROOT, expandHome(tool.cwd));
    if (!existsSync(cwd)) throw new ToolError(`${tool.name}: folder not found: ${cwd}`);

    mkdirSync(this.runDir, { recursive: true });
    const startedAt = new Date().toISOString();
    const log = openSync(this.logPath(tool.id), "a");
    writeSync(log, `\n--- ${startedAt} started by the home screen: ${commandLine(tool)}\n`);
    const [command, ...args] = tool.command;
    const child = spawn(command!, args, { cwd, detached: true, stdio: ["ignore", log, log] });
    closeSync(log);
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", (error) => reject(new ToolError(`${tool.name}: couldn't run ${command}: ${error.message}`)));
    });
    child.unref();
    writeFileSync(this.pidPath(tool.id), JSON.stringify({ pid: child.pid!, startedAt } satisfies PidFile) + "\n");
    return this.status(tool.id);
  }

  /**
   * Stops a tool: the process group the home screen started, or else whatever
   * listens on the tool's port. Waits for it to exit, then forces it.
   */
  async stop(id: string, options: { timeoutMs?: number } = {}): Promise<ToolStatus> {
    const tool = this.tool(id);
    const file = this.#readPid(tool.id);
    let pid: number | undefined;
    let group = false;
    if (file && isAlive(file.pid)) {
      pid = file.pid;
      group = true;
    } else if (await this.#probe(tool.host, tool.port)) {
      pid = await this.#findPid(tool.port);
      if (pid === undefined) throw new ToolError(`${tool.name} runs on port ${tool.port} but its process wasn't found`);
    }
    if (pid !== undefined) {
      signal(pid, group, "SIGTERM");
      const deadline = Date.now() + (options.timeoutMs ?? 8000);
      while (Date.now() < deadline && (isAlive(pid) || (await this.#probe(tool.host, tool.port)))) await sleep(150);
      if (isAlive(pid)) signal(pid, group, "SIGKILL");
    }
    rmSync(this.pidPath(tool.id), { force: true });
    return this.status(tool.id);
  }

  /** Stops every tool the home screen started; returns their names. */
  async stopManaged(): Promise<string[]> {
    const stopped: string[] = [];
    for (const tool of this.tools) {
      const file = this.#readPid(tool.id);
      if (file && isAlive(file.pid)) {
        await this.stop(tool.id);
        stopped.push(tool.name);
      }
    }
    return stopped;
  }
}
