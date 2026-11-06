import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Root of this repo (career-suite). */
export const SUITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** File, in a repo root, whose first line is the path of the data folder. */
export const DATA_POINTER_FILE = ".career-data";

export class DataRootError extends Error {}

function expand(path: string, base: string): string {
  const home = path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
  return isAbsolute(home) ? home : resolve(base, home);
}

/**
 * The data folder (bank/, applications/, library/ ...). Every app and the old
 * tools find it the same way:
 *  1. the CAREER_DATA environment variable, else
 *  2. the first line of a `.career-data` file in the repo root.
 * Relative paths and `~` are resolved against the repo root and the home folder.
 */
export function resolveDataRoot(options: { env?: NodeJS.ProcessEnv; repoRoot?: string } = {}): string {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ?? SUITE_ROOT;
  const fromEnv = env.CAREER_DATA?.trim();
  if (fromEnv) return expand(fromEnv, repoRoot);
  const pointer = join(repoRoot, DATA_POINTER_FILE);
  if (existsSync(pointer)) {
    const line = readFileSync(pointer, "utf8").split(/\r?\n/)[0]?.trim();
    if (line) return expand(line, repoRoot);
  }
  throw new DataRootError(
    `data folder not set: export CAREER_DATA=~/work/career-data, or write that path into ${pointer}`,
  );
}

/** The bank folder inside the data folder. */
export function resolveBankDir(options: Parameters<typeof resolveDataRoot>[0] = {}): string {
  return join(resolveDataRoot(options), "bank");
}
