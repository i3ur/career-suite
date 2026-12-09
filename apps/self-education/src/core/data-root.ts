import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Root of career-suite: its `.career-data` file is shared by every app. */
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

/** File in the career-suite root whose first line is the path of the shared data folder. */
export const DATA_POINTER_FILE = ".career-data";

function expand(path: string, base: string): string {
  const home = path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
  return isAbsolute(home) ? home : resolve(base, home);
}

/**
 * The shared career data folder (~/work/career-data), found the same way as by
 * Career Tracker and the new career apps: the CAREER_DATA environment variable,
 * else the first line of `.career-data` in the career-suite root. Undefined when neither is set.
 */
export function dataRoot(env: NodeJS.ProcessEnv = process.env, repoRoot: string = REPO): string | undefined {
  const fromEnv = env.CAREER_DATA?.trim();
  if (fromEnv) return expand(fromEnv, repoRoot);
  const pointer = join(repoRoot, DATA_POINTER_FILE);
  if (!existsSync(pointer)) return undefined;
  const line = readFileSync(pointer, "utf8").split(/\r?\n/)[0]?.trim();
  return line ? expand(line, repoRoot) : undefined;
}
