/**
 * Public guard for this public repo (see src/public-guard.ts). Run by the git
 * hooks in .githooks/ (`npm install` turns them on):
 *
 *   public-guard pre-commit          staged changes, file names and the commit identity
 *   public-guard commit-msg <file>   the commit message
 *   public-guard history [<range>]   every commit in the range (default: all), names and emails too
 *   public-guard terms               how many personal terms the data folder gives, and from where
 *
 * Exit 1 with a list of findings. `git commit --no-verify` skips the hooks
 * for one commit; to allow a word for good, add `!word` to <data>/public-guard.txt.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  formatFindings,
  loadGuardTerms,
  scanIdentity,
  scanMessage,
  scanStaged,
  type Finding,
} from "../src/public-guard.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });

function report(findings: Finding[], what: string, source: string): void {
  if (!findings.length) return;
  console.error(`public-guard: ${what} has data that must not go into this public repo (terms from ${source}):`);
  console.error(formatFindings(findings));
  console.error(
    "Fix it, then commit again. Use the noreply identity: git config user.email <id>+<login>@users.noreply.github.com\n" +
      "A false alarm: add `!word` to <data folder>/public-guard.txt, or skip once with git commit --no-verify.",
  );
  process.exitCode = 1;
}

const [command, arg] = process.argv.slice(2);
const { terms, source } = loadGuardTerms();

if (command === "pre-commit") {
  const diff = git("diff", "--cached", "-U0", "--no-color", "--diff-filter=ACMR");
  const files = git("diff", "--cached", "--name-only", "--diff-filter=ACR").split("\n").filter(Boolean);
  const findings = [
    ...scanIdentity("author", git("var", "GIT_AUTHOR_IDENT"), terms),
    ...scanIdentity("committer", git("var", "GIT_COMMITTER_IDENT"), terms),
    ...scanStaged({ diff, files, terms }),
  ];
  report(findings, "this commit", source);
} else if (command === "commit-msg" && arg) {
  report(scanMessage(readFileSync(arg, "utf8"), terms), "the commit message", source);
} else if (command === "history") {
  const range = arg ? [arg] : ["--all"];
  const findings: Finding[] = [];
  for (const sha of git("rev-list", ...range).split("\n").filter(Boolean)) {
    const at = (f: Finding): Finding => ({ ...f, where: `${sha.slice(0, 7)} ${f.where}` });
    const [author = "", committer = "", ...message] = git("show", "-s", "--format=%an <%ae>%n%cn <%ce>%n%B", sha).split("\n");
    findings.push(...scanIdentity("author", author, terms).map(at), ...scanIdentity("committer", committer, terms).map(at));
    findings.push(...scanMessage(message.join("\n"), terms).map(at));
    const diff = git("show", "--format=", "-U0", "--no-color", "--diff-filter=ACMR", sha);
    const files = git("show", "--format=", "--name-only", "--diff-filter=ACR", sha).split("\n").filter(Boolean);
    findings.push(...scanStaged({ diff, files, terms }).map(at));
  }
  report(findings, arg ? `history ${arg}` : "the history", source);
  if (!findings.length) console.log(`public-guard: history clean (terms from ${source})`);
} else if (command === "terms") {
  console.log(source);
} else {
  console.error("usage: public-guard pre-commit | commit-msg <file> | history [<range>] | terms");
  process.exitCode = 2;
}
