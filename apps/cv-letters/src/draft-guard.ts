import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { cvsDir, DataRootError, lettersDir, motivationsDir, resolveDataRoot, SUITE_ROOT } from "@career/core";

/**
 * Claude Code PreToolUse hook (see .claude/settings.json): stops Edit, Write,
 * MultiEdit and NotebookEdit on CV, letter and motivation files in the data
 * folder. Those change only through `npm run cv`, so every change is a new
 * revision that the review sees, and a motivation is saved only as the user
 * said it. Bash writes are not caught here.
 */

export const GUARD_MESSAGE =
  "CV and letter files change only through npm run cv: draft show <id> --edit, change that file, then draft save <id> --file " +
  "(letter show/letter save for letters; motivation save for a motivation). Every save makes a new revision, and the review checks it. " +
  "Do not edit files in cvs/, the letters folder or motivations/ directly.";

/** The real path of `path`: realpath of its nearest existing ancestor, with the rest appended. */
export function realPath(path: string): string {
  const missing: string[] = [];
  let at = resolve(path);
  for (;;) {
    try {
      return join(realpathSync.native(at), ...missing.reverse());
    } catch {
      const up = dirname(at);
      if (up === at) return join(at, ...missing.reverse());
      missing.push(basename(at));
      at = up;
    }
  }
}

// macOS and Windows file systems ignore case by default, so `CVS/` is `cvs/` there.
const foldCase = process.platform === "darwin" || process.platform === "win32";
const norm = (p: string) => (foldCase ? p.toLowerCase() : p);

function inside(file: string, dir: string): boolean {
  const f = norm(file);
  const d = norm(dir.endsWith(sep) ? dir : dir + sep);
  return f.startsWith(d);
}

/** The block message when `filePath` is in the data folder's cvs/, letters or motivations folder; undefined to allow. */
export function guardMessage(filePath: string, dataRoot: string | undefined, cwd: string = process.cwd()): string | undefined {
  if (!dataRoot || !filePath) return undefined;
  const file = realPath(isAbsolute(filePath) ? filePath : resolve(cwd, filePath));
  const root = realPath(dataRoot);
  const guarded = [cvsDir(root), lettersDir(root), motivationsDir(root)];
  return guarded.some((dir) => inside(file, dir)) ? GUARD_MESSAGE : undefined;
}

/** The main checkout of a git worktree (`.git` is a file there), else undefined. */
function mainCheckout(repo: string): string | undefined {
  const dotGit = join(repo, ".git");
  if (!existsSync(dotGit) || !statSync(dotGit).isFile()) return undefined;
  const gitdir = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim();
  if (!gitdir) return undefined;
  const worktreeGit = resolve(repo, gitdir);
  const commondir = join(worktreeGit, "commondir");
  const common = existsSync(commondir) ? resolve(worktreeGit, readFileSync(commondir, "utf8").trim()) : undefined;
  return common ? dirname(common) : undefined;
}

/**
 * The data folder, found the way `npm run data-root` finds it, from the hook's
 * cwd first. A worktree has no `.career-data` of its own, so its main checkout
 * is tried next, then this script's repo.
 */
export function findDataRoot(cwd: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const repos = [cwd, env.CLAUDE_PROJECT_DIR, SUITE_ROOT].filter((r): r is string => !!r);
  const candidates = repos.flatMap((r) => [r, mainCheckout(r)]).filter((r): r is string => !!r);
  for (const repoRoot of candidates) {
    try {
      return resolveDataRoot({ env, repoRoot });
    } catch (e) {
      if (!(e instanceof DataRootError)) throw e;
    }
  }
  return undefined;
}

type HookInput = { cwd?: string; tool_input?: { file_path?: unknown; notebook_path?: unknown } };

/** Runs the hook on its stdin JSON: 2 with the message on stderr to block, else 0. */
export function runGuard(stdin: string, env: NodeJS.ProcessEnv = process.env, err: (s: string) => void = (s) => process.stderr.write(s + "\n")): number {
  try {
    const input = JSON.parse(stdin) as HookInput;
    const paths = [input.tool_input?.file_path, input.tool_input?.notebook_path].filter((p): p is string => typeof p === "string" && p !== "");
    if (paths.length === 0) return 0;
    const cwd = input.cwd || process.cwd();
    const dataRoot = findDataRoot(cwd, env);
    for (const p of paths) {
      const message = guardMessage(p, dataRoot, cwd);
      if (message) {
        err(message);
        return 2;
      }
    }
    return 0;
  } catch (e) {
    // Never lock the agent out because the guard itself broke.
    err(`draft-guard: skipped (${e instanceof Error ? e.message : String(e)})`);
    return 0;
  }
}

// Run as a script, not when a test imports it.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let code = 0;
  try {
    code = runGuard(readFileSync(0, "utf8"));
  } catch (e) {
    process.stderr.write(`draft-guard: skipped (${e instanceof Error ? e.message : String(e)})\n`);
  }
  process.exit(code);
}
