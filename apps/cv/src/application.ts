import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { dataFolder, resolveDataRoot, type Job } from "@career/core";

/**
 * The job's application folder, applications/<folder>/, where an export
 * also puts a copy of its files under the names they are sent with.
 *
 * The folder is the one whose job/ holds this job's description file
 * (`<Title> at <Company>.md`, as job-create-jd names it; punctuation and
 * case are ignored), else the one named
 * after the company (lower case, words joined by hyphens). No folder: no copy;
 * an export never makes one.
 */

export type ApplicationDeps = {
  /** applications/ in the data folder. */
  applicationsDir?: () => string;
};

export function applicationsRoot(deps: ApplicationDeps): string {
  return deps.applicationsDir?.() ?? dataFolder(resolveDataRoot()).applications;
}

export function companyFolderName(company: string): string {
  return company
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** A file name without its punctuation: a title's "(m/f/d)" is "(m-f-d)" on disk. */
const loose = (name: string) => name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ").trim();

const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

export function applicationFolder(job: Pick<Job, "title" | "company">, deps: ApplicationDeps): string | undefined {
  const root = applicationsRoot(deps);
  if (!isDir(root)) return undefined;
  const listed = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
  const jd = loose(`${job.title} at ${job.company}.md`);
  const byJd = listed.filter((f) => {
    const dir = join(root, f, "job");
    return isDir(dir) && readdirSync(dir).some((name) => loose(name) === jd);
  });
  if (byJd.length === 1) return byJd[0];
  const byName = companyFolderName(job.company ?? "");
  return byName && listed.includes(byName) ? byName : undefined;
}

/**
 * Copies each file into the folder under its name. A file already there is
 * replaced only when it is the same, or when `owned` names it (the last export
 * wrote it, and that revision was not sent); else the copy gets `_r<revision>`
 * before the extension, so a sent or hand-made file stays as it was. The
 * last export's own copies that this one didn't replace are removed.
 * Returns the names written.
 */
export function copyToApplication(
  files: { from: string; name: string }[],
  folder: string,
  owned: readonly string[],
  revision: number,
): string[] {
  const written = files.map(({ from, name }) => {
    const target = join(folder, name);
    const keep = existsSync(target) && !owned.includes(name) && !readFileSync(target).equals(readFileSync(from));
    const to = keep ? name.replace(/(\.[a-z]+)$/, `_r${revision}$1`) : name;
    copyFileSync(from, join(folder, to));
    return to;
  });
  // The last export's own copies under other names are out of date.
  for (const name of owned) if (!written.includes(name)) rmSync(join(folder, name), { force: true });
  return written;
}
