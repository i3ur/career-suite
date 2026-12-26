import { dirname, join, resolve } from "node:path";

/**
 * The layout of the data folder: the one place that knows its folder and file
 * names. Apps ask these functions for paths and never join a name by hand.
 * Finding the data folder itself is `resolveDataRoot` (data-root.ts).
 */
const TOP = {
  bank: "bank",
  jobs: "jobs",
  gaps: "gaps",
  fits: "fits",
  cvs: "cvs",
  applications: "applications",
  library: "library",
} as const;

export type DataFolder = { root: string; models: string } & { [K in keyof typeof TOP]: string };

/** Top-level paths of the data folder at `root`. */
export function dataFolder(root: string): DataFolder {
  const paths = Object.fromEntries(Object.entries(TOP).map(([key, name]) => [key, join(root, name)]));
  return { root, models: join(root, "models.toml"), ...paths } as DataFolder;
}

/** Folders that `data init` makes (and the apps write into); bank/ has its own setup. */
export const DATA_FOLDERS = Object.values(TOP)
  .filter((name) => name !== TOP.bank)
  .sort() as Exclude<(typeof TOP)[keyof typeof TOP], typeof TOP.bank>[];

/** The library folder's name, also used by Self Education without a data folder. */
export const LIBRARY_FOLDER = TOP.library;

/** Where checks and CVs that cite the bank are saved: gaps/v3/, fits/v3/ and cvs/v3/. */
export function resultFolder(base: string): string {
  return join(base, "v3");
}

/** Inside applications/. */
export function applicationsFolder(applications: string): { tracker: string; trackerExport: string } {
  return {
    tracker: join(applications, "tracker.json"),
    trackerExport: join(applications, "tracker.md"),
  };
}

/**
 * The data folder that holds `top`, one of its top folders (bank/, cvs/,
 * applications/ ...), for code that is given only that folder.
 */
export function dataRootOf(top: string): string {
  return dirname(resolve(top));
}
