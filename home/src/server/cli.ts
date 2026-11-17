/**
 * npm run status          what runs: the home screen and each tool, with pid and log
 * npm run stop            stop the home screen and every tool it started
 * npm run stop -- <tool>  stop one tool, even one started elsewhere (career-tracker, gap-checker, gap-service, self-education)
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { commandLine } from "../products.ts";
import { HOME_PID_FILE, runningHome } from "./home-pid.ts";
import { isAlive, ProcessManager, ToolError } from "./processes.ts";

const processes = new ProcessManager();

function pad(text: string, width: number): string {
  return text.padEnd(width);
}

async function status(): Promise<void> {
  const home = runningHome(processes.runDir);
  console.log(pad("Home screen", 16), home ? `running   ${home.url}  pid ${home.pid}` : "stopped   npm start");
  for (const tool of processes.tools) {
    const state = await processes.status(tool.id);
    const how = state.managed ? "started by the home screen" : state.running ? "started elsewhere" : "";
    const pid = state.pid ? `pid ${state.pid}` : "";
    const line = state.running
      ? `running   ${tool.url}  ${[pid, how].filter(Boolean).join(", ")}`
      : state.managed
        ? `starting  pid ${state.pid}`
        : `stopped${state.exited ? " (exited, see log)" : ""}   ${commandLine(tool)}`;
    console.log(pad(tool.name, 16), line);
  }
  console.log(`\nLogs: ${processes.runDir}`);
}

async function stop(ids: string[]): Promise<void> {
  if (ids.length > 0) {
    for (const id of ids) {
      const state = await processes.stop(id);
      console.log(`${processes.tool(id).name}: ${state.running ? "still running" : "stopped"}`);
    }
    return;
  }
  const stopped = await processes.stopManaged();
  const home = runningHome(processes.runDir);
  if (home) {
    // Stop the watcher first so it doesn't start the home screen again, then the home screen.
    if (home.parentPid && isAlive(home.parentPid)) process.kill(home.parentPid, "SIGTERM");
    process.kill(home.pid, "SIGINT");
    for (let i = 0; i < 50 && isAlive(home.pid); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    rmSync(join(processes.runDir, HOME_PID_FILE), { force: true });
    stopped.push("the home screen");
  }
  console.log(stopped.length ? `Stopped ${stopped.join(", ")}` : "Nothing started by the home screen is running.");
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "status") await status();
  else if (command === "stop") await stop(args);
  else {
    console.error("usage: cli.ts status | stop [tool...]");
    process.exit(2);
  }
} catch (error) {
  if (!(error instanceof ToolError)) throw error;
  console.error(error.message);
  process.exit(1);
}
