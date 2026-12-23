/**
 * What helps choose the next saved JD: its fit check, posting date, location
 * and the last availability check. Read-only: it writes no file and never
 * opens a link. Filters and sorting work on this summary, not on the tracker.
 */
import { existsSync, readFileSync } from "node:fs";
import { dataFolder, dataRootOf, detectBankFormat, jobFit, readJobs, resultFolder, v3, type Job } from "@career/core";
import { currentFit, loadGapBank, type GapBank } from "@career/gap-checker";
import type { Availability } from "./availability.ts";
import { classifyApplication } from "./classify.ts";
import { jobFileForRow, matchingJobs, readableMarkdownJd, type PrepPaths } from "./prep.ts";
import { validReminderDate } from "./reminders.ts";
import { roleSlug, TrackerError, type TrackerRow } from "./tracker.ts";

export const BACKLOG_SORTS = ["default", "fit", "posted"] as const;
export type BacklogSort = (typeof BACKLOG_SORTS)[number];
/** The last check in this dashboard session. `unchecked`: a link nobody checked yet. */
export const AVAILABILITY_STATES = ["open", "unknown", "closed", "unchecked", "no_link"] as const;
export type AvailabilityState = (typeof AVAILABILITY_STATES)[number];

export type BacklogFit =
  /** share: must-haves rated strong, 0 to 1 (all requirements when the job has no must-haves). */
  | { status: "current"; share: number; text: string; checked: string }
  | { status: "stale"; checked: string }
  | { status: "missing"; why?: string };

export interface BacklogItem {
  id: string;
  company: string;
  starred: boolean;
  cv_date: string;
  location: string;
  /** The date in the JD's own fact lines, or null. Never a CV, scan or file date. */
  posted: string | null;
  fit: BacklogFit;
  availability: { status: AvailabilityState; checked?: string };
}

export interface BacklogFilters {
  starred?: boolean;
  /** Part of the location, any case. */
  location?: string;
  availability?: string;
  sort?: string;
}

/** Checks made since the dashboard started, by row ID. A result counts only for the link it was made for. */
export type AvailabilityChecks = Map<string, { url: string; result: Availability; checked: string }>;

/** `Label: value` lines above the JD's first section heading. */
function factLines(text: string): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (/^#{2,6}\s/.test(line)) break;
    const match = /^[\s*-]*([A-Za-z][A-Za-z ]*?)\**:\**\s*(.*?)\s*$/.exec(line);
    if (match) facts.push({ label: match[1]!.toLowerCase(), value: match[2]!.replace(/\**$/, "") });
  }
  return facts;
}

const POSTED = new Set(["posted", "date posted", "posted on", "posted date", "published", "date published", "published on"]);

/** Only one full calendar date, not in the future, counts. "2 weeks ago" and conflicting dates are unknown. */
export function postingDate(text: string, day: string): string | null {
  const values = new Set(factLines(text).filter(({ label }) => POSTED.has(label)).map(({ value }) => value.replace(/T\S*$/, "")));
  const [date] = values;
  return values.size === 1 && validReminderDate(date) && date <= day ? date : null;
}

function fitReader(paths: PrepPaths) {
  const fits = dataFolder(dataRootOf(paths.applications)).fits;
  let bank: { fitsDir: string; bank: GapBank } | undefined;
  // Read once, and only when a job needs it.
  const load = () => bank ??= {
    fitsDir: resultFolder(fits, detectBankFormat(paths.bank) === v3.FORMAT ? 3 : 2), bank: loadGapBank(paths.bank),
  };
  return (job: Job): BacklogFit => {
    let view;
    try {
      const selected = load();
      const fit = currentFit(job.id, { fitsDir: () => selected.fitsDir }, selected.bank);
      view = fit && jobFit(job, fit, []);
    } catch {
      return { status: "missing", why: "the fit or the bank could not be read" };
    }
    if (!view) return { status: "missing" };
    if (view.stale || !view.rows.length) return { status: "stale", checked: view.checked };
    const { mustStrong, musts, strong } = view.counts;
    const [part, whole, name] = musts ? [mustStrong, musts, "must-haves"] : [strong, view.rows.length, "requirements"];
    return { status: "current", share: part / whole, text: `${part} of ${whole} ${name} strong`, checked: view.checked };
  };
}

/** One summary per row in the Backlog column. */
export function backlogItems(paths: PrepPaths, rows: TrackerRow[], checks: AvailabilityChecks, day: string): BacklogItem[] {
  const dir = paths.applications;
  const backlog = rows.filter((row) => classifyApplication(row, day).column === "backlog");
  let jobs: Job[] = [];
  let jobsProblem: string | undefined;
  try {
    jobs = readJobs(paths.jobs ?? dataFolder(dataRootOf(dir)).jobs);
  } catch {
    jobsProblem = "the saved jobs could not be read";
  }
  const read = backlog.map((row) => {
    const jobFile = jobFileForRow(dir, row);
    const jd = readableMarkdownJd(jobFile, row.role ?? "");
    return { row, text: jd && existsSync(jd) ? readFileSync(jd, "utf8") : "", matches: matchingJobs(jobs, row, [jd, jobFile]) };
  });
  const users = (job: Job) => read.filter(({ matches }) => matches.includes(job));
  const fitOf = fitReader(paths);

  return read.map(({ row, text, matches }): BacklogItem => {
    // Two roles can share one careers link: then the job belongs to the role with its title.
    const own = matches.filter((job) => users(job).length === 1 || roleSlug(job.title) === roleSlug(row.role ?? ""));
    const fit: BacklogFit = own.length === 1 ? fitOf(own[0]!)
      : { status: "missing", ...(jobsProblem ? { why: jobsProblem } : matches.length ? { why: "several saved jobs or roles match" } : {}) };
    const url = row.link?.url;
    const check = checks.get(row.id);
    return {
      id: row.id,
      company: row.company ?? "",
      starred: !!row.favorite,
      cv_date: row.cv_date ?? "",
      location: row.location || factLines(text).find(({ label }) => label === "location")?.value || "",
      posted: postingDate(text, day),
      fit,
      availability: !url ? { status: "no_link" }
        : check?.url === url ? { status: check.result, checked: check.checked }
        : { status: "unchecked" },
    };
  });
}

const FIT_ORDER = { current: 0, stale: 1, missing: 2 } as const;

function reasonFor(item: BacklogItem, sort: BacklogSort): string {
  if (sort === "fit") {
    if (item.fit.status === "current") return `Current Fit: ${item.fit.text}`;
    return item.fit.status === "stale" ? "Below current Fits: this Fit is out of date" : "Below checked JDs: no Fit";
  }
  if (sort === "posted") return item.posted ? `Posted ${item.posted}` : "Below dated JDs: posting date unknown";
  if (item.starred) return "Starred";
  return item.cv_date ? `By CV date: ${item.cv_date}` : "By company: no star or CV date";
}

/** Filters and sorts without changing the items. Ties keep starred first, then company and ID. */
export function selectBacklog(items: BacklogItem[], filters: BacklogFilters = {}): (BacklogItem & { reason: string })[] {
  const { starred, availability } = filters;
  const sort = (filters.sort || "default") as BacklogSort;
  if (!BACKLOG_SORTS.includes(sort)) throw new TrackerError("Unknown backlog sort.");
  if (availability && !(AVAILABILITY_STATES as readonly string[]).includes(availability)) throw new TrackerError("Unknown availability.");
  const location = filters.location?.trim().toLowerCase();
  const share = (item: BacklogItem) => (item.fit.status === "current" ? item.fit.share : 0);
  const bySort = (a: BacklogItem, b: BacklogItem) =>
    sort === "fit" ? FIT_ORDER[a.fit.status] - FIT_ORDER[b.fit.status] || share(b) - share(a)
    : sort === "posted" ? (b.posted ?? "").localeCompare(a.posted ?? "")
    : 0;
  return items
    .filter((item) => (!starred || item.starred) && (!location || item.location.toLowerCase().includes(location)) &&
      (!availability || item.availability.status === availability))
    .sort((a, b) => bySort(a, b) || Number(b.starred) - Number(a.starred) || (sort === "default" ? b.cv_date.localeCompare(a.cv_date) : 0) ||
      a.company.localeCompare(b.company) || a.id.localeCompare(b.id))
    .map((item) => ({ ...item, reason: reasonFor(item, sort) }));
}
