import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
 * the app never makes one.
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

/** Place a copy under the usual name or an unused revision-suffixed name. */
export function copyExact(from: string, folder: string, name: string, revision: number) {
  const bytes = readFileSync(from);
  for (let i = 0; ; ++i) {
    const dest = i ? name.replace(/(\.[^.]+)$/, "_r" + revision + (i > 1 ? "_" + i : "") + "$1") : name;
    const path = join(folder, dest);
    try { writeFileSync(path, bytes, { flag: "wx", mode: 0o600 }); return dest; }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (readFileSync(path).equals(bytes)) return dest;
    }
  }
}
