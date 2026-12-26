import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { cvDraftId, exportFileName, readJob, readVersion, versionFile, type ExportFormat } from "@career/core";
import { GapError } from "@career/gap-checker";
import { applicationsRoot, type ApplicationDeps } from "./application.ts";
import type { DraftDeps } from "./draft.ts";
import { exportedVersion } from "./v3/history.ts";
import { setupFor } from "./v3/material.ts";
import { locations, validTarget } from "./v3/store.ts";

/**
 * The application folders a sent PDF can go to, and the files of approved and
 * sent revisions. Approve, export and mark sent are in v3/history.ts.
 */

const APPLICATION = /^[a-z0-9][a-z0-9._-]*$/;

/** Company folders under applications/, for the page's "copy to" list. */
export function listApplications(deps: ApplicationDeps): string[] {
  const root = applicationsRoot(deps);
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && APPLICATION.test(e.name))
    .map((e) => e.name)
    .sort();
}

/**
 * A revision's file, with the name it should get. CVs sent before the current
 * bank format stay in cvs/versions/. Their revision numbers can repeat a
 * current one: `legacy` asks for the older file. Never reads the bank.
 */
export function versionDownload(target: string, revision: number, format: ExportFormat, deps: DraftDeps, legacy = false): { path: string; name: string } {
  validTarget(target);
  const dir = deps.cvsDir();
  const id = cvDraftId(target);
  const version = readVersion(id, revision, dir);
  if (!legacy && (existsSync(join(locations(deps).revision(target, revision), "export")) || !version))
    return exportedVersion(target, revision, format, deps);
  const path = versionFile(id, revision, format, dir);
  if (!version?.sent || !existsSync(path)) throw new GapError(`Revision ${revision} has no sent ${format.toUpperCase()}.`, 404);
  const title = readJob(target, deps.jobsDir()) ?? { title: setupFor(target, deps)?.title ?? target };
  const name = exportFileName(version.draft, title, format).replace(new RegExp(`\\.${format}$`), `_r${revision}.${format}`);
  return { path, name };
}
