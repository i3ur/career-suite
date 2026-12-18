import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BANK_FILE } from "./bank-v2/kinds.ts";
import { readVersionedBank } from "./versioned-bank.ts";
import { dataFolder } from "./data-folder.ts";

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
export function resolveDataRoot(options: DataRootOptions = {}): string {
  const found = findDataRoot(options);
  if (found !== undefined) return found;
  throw new DataRootError(
    `data folder not set: export CAREER_DATA=~/work/career-data, or write that path into ${join(options.repoRoot ?? SUITE_ROOT, DATA_POINTER_FILE)}`,
  );
}

export type DataRootOptions = { env?: NodeJS.ProcessEnv; repoRoot?: string };

/** Like `resolveDataRoot`, but undefined when no data folder is set, for apps that also work without one. */
export function findDataRoot(options: DataRootOptions = {}): string | undefined {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ?? SUITE_ROOT;
  const fromEnv = env.CAREER_DATA?.trim();
  if (fromEnv) return expand(fromEnv, repoRoot);
  const pointer = join(repoRoot, DATA_POINTER_FILE);
  if (!lstatSync(pointer, { throwIfNoEntry: false })) return undefined;
  const line = readFileSync(pointer, "utf8").split(/\r?\n/)[0]?.trim();
  return line ? expand(line, repoRoot) : undefined;
}

/** The bank folder inside the data folder. */
export function resolveBankDir(options: DataRootOptions = {}): string {
  return applicationBankDir(resolveDataRoot(options), (options.env ?? process.env).BANK_PATH);
}

export function applicationBankDir(root: string, override?: string) {
  const dir = dataFolder(root).bank;
  if (override?.trim() && resolve(override.trim()) !== resolve(dir)) throw new DataRootError("Conflicting bank override. Select the data root instead.");
  return dir;
}

export type DataSource = "CAREER_DATA" | typeof DATA_POINTER_FILE;

/**
 * Where the data folder stands, for agents and scripts that must not fail on a
 * new machine:
 *  - `no-folder`: neither CAREER_DATA nor `.career-data` names a folder
 *  - `folder-missing`: the named path does not exist or is not a folder
 *  - `no-bank`: the folder exists but has no `bank/bank.md`
 *  - `bad-bank`: `bank/bank.md` exists but this code can't read its format
 *  - `ok`: the folder has a bank this code reads
 */
export type DataStatus =
  | { state: "no-folder"; message: string }
  | { state: "folder-missing" | "no-bank" | "bad-bank" | "ok"; path: string; bankDir: string; source: DataSource; message: string };

/** Never throws: reports the data folder's state with its path and a one-line message. */
export function dataStatus(options: DataRootOptions = {}): DataStatus {
  const env = options.env ?? process.env;
  let path: string;
  try {
    path = resolveDataRoot(options);
  } catch (error) {
    if (!(error instanceof DataRootError)) throw error;
    return { state: "no-folder", message: error.message };
  }
  const source: DataSource = env.CAREER_DATA?.trim() ? "CAREER_DATA" : DATA_POINTER_FILE;
  const bankDir = dataFolder(path).bank;
  const at = { path, bankDir, source };
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    return { state: "folder-missing", ...at, message: `${source} names ${path}, which is not a folder` };
  }
  if (!existsSync(join(bankDir, BANK_FILE))) {
    const old = existsSync(bankDir) ? ` (${bankDir} has no ${BANK_FILE}; an old bank needs \`bank convert\`)` : "";
    return { state: "no-bank", ...at, message: `First intake required for v3. No bank in ${path}${old}` };
  }
  try {
    const { format } = readVersionedBank(applicationBankDir(path, env.BANK_PATH));
    return { state: "ok", ...at, message: "bank " + format + " in " + path };
  } catch (error) {
    return { state: "bad-bank", ...at, message: String(error) };
  }
}
