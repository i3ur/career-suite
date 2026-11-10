import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isAlive } from "./processes.ts";

/** In the run folder: the running home screen's pid and address. */
export const HOME_PID_FILE = "home.json";

export interface HomePidFile {
  pid: number;
  /** The `tsx watch` process that restarts it; `npm run stop` ends that too. */
  parentPid: number;
  url: string;
  startedAt: string;
}

/** The home screen that's running, if any. */
export function runningHome(runDir: string): HomePidFile | undefined {
  try {
    const file = JSON.parse(readFileSync(join(runDir, HOME_PID_FILE), "utf8")) as HomePidFile;
    return isAlive(file.pid) ? file : undefined;
  } catch {
    return undefined;
  }
}
