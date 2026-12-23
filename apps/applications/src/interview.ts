/**
 * Everything the interview preparation view shows for one application.
 * Read-only: opening it makes no pack or request file. Each part is read on
 * its own, so a missing JD or an unreadable bank does not hide the rest.
 */
import { readFileSync } from "node:fs";
import { extname, relative, sep } from "node:path";
import { jobFileForRow, packPath, packUrl, packVersion, prepMaterial, readableMarkdownJd, type PrepMaterial, type PrepPaths } from "./prep.ts";
import { cvCandidates, quotePath, real, resolveCvFile, rowSlug, type TrackerRow } from "./tracker.ts";

type Unavailable = { status: "unavailable"; message: string };

export interface InterviewMaterials {
  id: string;
  company: string;
  role: string;
  /** null: no interview date recorded. */
  interview: string | null;
  jd: { status: "ready"; name: string; url: string; text: string | null } | { status: "missing"; folder: string } | Unavailable;
  /** Only the CV the user assigned counts; candidates are never picked for them. */
  cv: ({ status: "assigned"; path: string; url: string } | { status: "unassigned" } | { status: "missing"; path: string }) & { candidates: string[] } | Unavailable;
  pack:
    | { status: "ready"; version: number; path: string; url: string; prompt: string }
    | { status: "none" }
    | { status: "missing"; path: string; command: string }
    | Unavailable;
  material: ({ status: "ready" } & PrepMaterial) | Unavailable;
}

function part<T>(read: () => T): T | Unavailable {
  try {
    return read();
  } catch (error) {
    return { status: "unavailable", message: (error as Error).message };
  }
}

export function interviewMaterials(paths: PrepPaths, row: TrackerRow): InterviewMaterials {
  const dir = paths.applications;
  const fileUrl = (path: string) => `/files/${quotePath(relative(real(dir), real(path)).split(sep).join("/"))}`;
  return {
    id: row.id,
    company: row.company ?? "",
    role: row.role ?? "",
    interview: row.next_event?.at || null,
    jd: part((): InterviewMaterials["jd"] => {
      const file = jobFileForRow(dir, row);
      if (!file) return { status: "missing", folder: `applications/${rowSlug(row)}/job/` };
      const markdown = readableMarkdownJd(file, row.role ?? "");
      const shown = markdown ?? file;
      return {
        status: "ready", name: shown.slice(shown.lastIndexOf(sep) + 1), url: fileUrl(shown),
        text: extname(shown).toLowerCase() === ".md" ? readFileSync(shown, "utf8") : null,
      };
    }),
    cv: part((): InterviewMaterials["cv"] => {
      const candidates = cvCandidates(dir, rowSlug(row));
      if (!row.cv_file) return { status: "unassigned", candidates };
      const path = resolveCvFile(dir, row.cv_file);
      return path ? { status: "assigned", path: row.cv_file, url: fileUrl(path), candidates } : { status: "missing", path: row.cv_file, candidates };
    }),
    pack: part((): InterviewMaterials["pack"] => {
      const version = packVersion(paths, row);
      if (version === undefined) return { status: "none" };
      const pack = packPath(paths, row);
      if (!pack.exists) return { status: "missing", path: pack.pack_path, command: `${pack.command} --new-version` };
      return { status: "ready", version, path: pack.pack_path, url: packUrl(paths, pack), prompt: pack.prompt };
    }),
    material: part(() => ({ status: "ready" as const, ...prepMaterial(paths, row) })),
  };
}
