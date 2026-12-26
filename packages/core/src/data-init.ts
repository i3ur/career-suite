import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { checkLocation } from "./bank-location.ts";
import { DATA_FOLDERS, dataFolder } from "./data-folder.ts";

export class DataInitError extends Error {}

const README = `# Career data

Data for career-suite: the Evidence Bank (\`bank/\`), jobs, gaps, CVs and applications.
career-suite holds the code; this folder holds only data. Point career-suite at it with
\`CAREER_DATA=<this folder>\` or a \`.career-data\` file in career-suite, then run
\`npm run --silent data-root -- --json\` there to check.
`;

const GITIGNORE = `.DS_Store
**/.DS_Store
`;

/** Entries an empty folder may still have: its own repo, and the file macOS Finder adds. */
const IGNORED = new Set([".git", ".DS_Store"]);

/** The path with symlinks resolved as far as it exists (macOS /var is /private/var). */
function real(path: string): string {
  let existing = path;
  while (!existsSync(existing)) existing = dirname(existing);
  return join(realpathSync(existing), relative(existing, path));
}

/** The top of the git work tree that holds `path`'s nearest existing folder, or undefined. */
function gitTop(path: string): string | undefined {
  let existing = path;
  while (!existsSync(existing)) existing = dirname(existing);
  try {
    const out = execFileSync("git", ["-C", existing, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return realpathSync(out.trim());
  } catch {
    return undefined;
  }
}

export interface InitResult {
  dir: string;
  /** Folders and files made, relative to `dir`. */
  created: string[];
  gitInit: boolean;
}

/**
 * Makes a new data folder: the folders the apps write into, a README, and
 * `git init`. There is no bank yet: first intake creates `bank/`, because a
 * valid bank needs a confirmed Person and Source.
 * Two checks: the folder is outside every git repo (or is the top of its own
 * repo), and it is empty (or does not exist yet). Inside career-suite fails the
 * first check; a folder around it, such as ~/work, fails the second.
 */
export function initDataFolder(target: string): InitResult {
  const dir = real(resolve(target));
  if (existsSync(dir) && !statSync(dir).isDirectory()) throw new DataInitError(`${dir} is a file, not a folder`);
  checkLocation(dataFolder(dir).bank, { createParents: true });
  const top = gitTop(dir);
  if (top && top !== dir) throw new DataInitError(`${dir} is inside the git repo ${top}; choose a folder outside every repo`);
  const entries = existsSync(dir) ? readdirSync(dir).filter((name) => !IGNORED.has(name)) : [];
  if (entries.length > 0) throw new DataInitError(`${dir} is not empty (${entries.slice(0, 3).join(", ")}${entries.length > 3 ? ", ..." : ""}); choose an empty or new folder`);

  const created: string[] = [];
  const keep = (folder: string) => {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, ".gitkeep"), "");
    created.push(`${folder}/`);
  };
  for (const folder of DATA_FOLDERS) keep(folder);
  for (const [file, text] of [["README.md", README], [".gitignore", GITIGNORE]] as const) {
    writeFileSync(join(dir, file), text);
    created.push(file);
  }
  const gitInit = !top;
  if (gitInit) execFileSync("git", ["init", "--quiet", dir], { stdio: "ignore" });
  return { dir, created, gitInit };
}

/**
 * True while `dir` is still as `initDataFolder` left it, before first intake:
 * no bank and no saved work. Private settings files don't count as work.
 */
export function isFreshDataFolder(dir: string): boolean {
  const known = new Set<string>([...IGNORED, ...DATA_FOLDERS, "README.md", ".gitignore", "public-guard.txt", "models.toml"]);
  return existsSync(dir) && readdirSync(dir).every((name) => known.has(name)) &&
    DATA_FOLDERS.every((folder) => existsSync(join(dir, folder)) &&
      readdirSync(join(dir, folder)).every((name) => name === ".gitkeep" || name === ".DS_Store"));
}
