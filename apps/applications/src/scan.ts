/**
 * The scan: one tracker row per job file under applications/<company>/job/,
 * with the user's state carried over from tracker.json. The scan never drops
 * a row on its own and never guesses a CV.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { zipTexts } from "./docx.ts";
import {
  STICKY_STATUSES,
  TRACKER_VERSION,
  localDate,
  makeRowId,
  quotePath,
  real,
  resolveCvFile,
  findRow,
  readTracker,
  rowNeedsCv,
  rowSlug,
  today,
  trackerPath,
  unquote,
  writeTracker,
  TrackerError,
  type FileLink,
  type Link,
  type Tracker,
  type TrackerRow,
} from "./tracker.ts";
import { applicationsFolder } from "@career/core";

const JOB_AT = /\s+at\s+/i;
const URL = /https?:\/\/[^\s<>"']+/g;
const SCHEMA_URL_MARKERS = ["schemas.openxmlformats.org", "w3.org/2001", "schemas.microsoft.com"];
const JOB_SUFFIXES = new Set([".md", ".docx", ".pdf"]);
/** Outcome attribution, written by older tools; left out until recorded. */
const ATTRIBUTION_FIELDS = ["archetype", "precedent", "fit_score", "rubric_score"] as const;

export type Log = (line: string) => void;

export interface ScanOptions {
  /** Run date for the Applied date backfill, YYYY-MM-DD. */
  date?: string;
  /** Drop rows whose job file is missing and that hold no user state. */
  prune?: boolean;
  /** With prune, drop missing rows that hold user state too. */
  pruneWithState?: boolean;
  log?: Log;
}

export function slugToCompany(slug: string): string {
  return slug
    .split("-")
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1).toLowerCase() : part))
    .join(" ");
}

function stem(name: string): string {
  return name.slice(0, name.length - extname(name).length);
}

/** `<Role> at <Company>.md` → [role, company]; no " at " gives an empty company. */
export function roleAndCompanyFromFilename(name: string): [string, string] {
  const base = stem(name).replaceAll("_", " ");
  const match = JOB_AT.exec(base);
  if (!match) return [base.trim(), ""];
  return [base.slice(0, match.index).trim(), base.slice(match.index + match[0].length).trim()];
}

/** The role: the first line of a Markdown job file, else the file name before " at ". */
export function roleFromJobFile(path: string): string {
  const [role] = roleAndCompanyFromFilename(path.slice(path.lastIndexOf(sep) + 1));
  if (extname(path).toLowerCase() === ".md") {
    const first = (readFileSync(path, "utf8").split(/\r\n|\r|\n/)[0] ?? "").trim().replace(/^#+/, "").trim();
    if (first && !first.startsWith("http")) return first;
  }
  return role;
}

export function cleanUrl(raw: string): string {
  let url = raw.replace(/[).,;]+$/, "").replaceAll("&amp;", "&");
  url = unquote(url);
  const linkedin = /(https:\/\/(?:www\.)?linkedin\.com\/jobs\/view\/\d+)/i.exec(url);
  return linkedin ? `${linkedin[1]}/` : url;
}

export function urlsInText(text: string): string[] {
  const urls: string[] = [];
  for (const raw of text.match(URL) ?? []) {
    const url = cleanUrl(raw);
    if (!SCHEMA_URL_MARKERS.some((marker) => url.includes(marker)) && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

export function urlsInJobFile(path: string): string[] {
  const suffix = extname(path).toLowerCase();
  if (suffix === ".md") return urlsInText(readFileSync(path, "utf8").split(/\r\n|\r|\n/).slice(0, 20).join("\n"));
  if (suffix === ".pdf") return urlsInText(readFileSync(path).toString("latin1"));
  if (suffix === ".docx") {
    const urls: string[] = [];
    for (const { text } of zipTexts(path, (name) => name.endsWith(".xml") || name.endsWith(".rels"))) {
      for (const url of urlsInText(text)) if (!urls.includes(url)) urls.push(url);
    }
    return urls;
  }
  return [];
}

export function linkLabel(url: string): string {
  const lowered = url.toLowerCase();
  if (lowered.includes("linkedin.com")) return "LinkedIn";
  if (lowered.includes("greenhouse.io")) return "Greenhouse";
  if (lowered.includes("ashbyhq.com")) return "Ashby";
  const host = lowered.replace(/^https?:\/\//, "").split("/")[0]!;
  let labels = host.replace(/^www\./, "").split(".");
  // careers.acme.com, apply.careers.acme.com, jobs.acme.com → Acme careers
  while (labels.length > 2 && ["apply", "careers", "jobs"].includes(labels[0]!)) labels = labels.slice(1);
  const first = labels[0] ?? "";
  return `${first.charAt(0).toUpperCase()}${first.slice(1)} careers`;
}

/** Job files in a job/ folder: Markdown first, then by name. */
export function listJobFiles(jobDir: string): string[] {
  if (!existsSync(jobDir) || !statSync(jobDir).isDirectory()) return [];
  return readdirSync(jobDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && JOB_SUFFIXES.has(extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const ma = extname(a).toLowerCase() === ".md" ? 0 : 1;
      const mb = extname(b).toLowerCase() === ".md" ? 0 : 1;
      if (ma !== mb) return ma - mb;
      const la = a.toLowerCase();
      const lb = b.toLowerCase();
      return la < lb ? -1 : la > lb ? 1 : 0;
    })
    .map((name) => join(jobDir, name));
}

export function deriveStatus(applied: boolean, existing: string): string {
  if (STICKY_STATUSES.has(existing)) return existing;
  return applied ? "submitted" : "draft";
}

export function deriveAppliedDate(applied: boolean, existing: string, runDate: string): string {
  if (!applied) return existing;
  return existing || runDate;
}

/**
 * Keeps a stored CV date when the file's date is later. The stored date is
 * the prep date; a checkout stamps every file with the clone time, which is
 * later, so that stamp does not replace it. An earlier date still wins.
 */
export function keptCvDate(existing: string, computed: string): string {
  const old = (existing || "").trim();
  const now = (computed || "").trim();
  if (!now) return old;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (iso.test(old) && iso.test(now) && now > old) return old;
  return now;
}

const keyOf = (company: string, role: string) => `${company.toLowerCase()}\u0000${role.toLowerCase()}`;

/** The old row for a company and role: same role, else one role a prefix of the other, else the company's only row. */
export function findExistingRow(
  rows: Map<string, TrackerRow>,
  company: string,
  role: string,
  totalJobFiles = 1,
): TrackerRow | undefined {
  const exact = rows.get(keyOf(company, role));
  if (exact) return exact;
  const roleLower = role.toLowerCase();
  const companyRows = [...rows.values()].filter((row) => (row.company ?? "").toLowerCase() === company.toLowerCase());
  for (const row of companyRows) {
    const other = (row.role ?? "").toLowerCase();
    if (other === roleLower || roleLower.startsWith(other) || other.startsWith(roleLower)) return row;
  }
  if (companyRows.length === 1 && totalJobFiles === 1) return companyRows[0];
  return undefined;
}

/** True when a row holds anything the user set. */
export function hasUserState(row: Partial<TrackerRow>): boolean {
  return Boolean(
    row.applied ||
      row.applied_date ||
      (row.status || "draft") !== "draft" ||
      row.stage ||
      (row.stage_dates && Object.keys(row.stage_dates).length) ||
      row.cv_file ||
      row.favorite ||
      row.comments ||
      row.next_event,
  );
}

function fileLink(dir: string, path: string, label: string): FileLink {
  // Both sides real: resolveCvFile gives a real path, and dir may sit under a symlink.
  return { kind: label.toLowerCase(), path: quotePath(relative(real(dir), real(path)).split(sep).join("/")), label };
}

function scanJobFile(
  dir: string,
  companySlug: string,
  jobFile: string,
  existingRows: Map<string, TrackerRow>,
  runDate: string,
  totalJobFiles: number,
  matched: Set<string>,
  log: Log,
): TrackerRow {
  const role = roleFromJobFile(jobFile);
  const [, companyFromName] = roleAndCompanyFromFilename(jobFile.slice(jobFile.lastIndexOf(sep) + 1));
  const company = companyFromName || slugToCompany(companySlug);
  const existing = findExistingRow(existingRows, company, role, totalJobFiles);
  if (existing) matched.add(keyOf(existing.company ?? "", existing.role ?? ""));

  const urls = urlsInJobFile(jobFile);
  let link: Link | null = null;
  if (urls.length) link = { label: linkLabel(urls[0]!), url: urls[0]! };
  else if (existing?.link?.url) link = { label: existing.link.label ?? "", url: existing.link.url };

  // The CV is only what the user assigned (`cv_file`).
  let cvPath: string | undefined;
  let cvDate = "";
  if (existing?.cv_file) {
    cvPath = resolveCvFile(dir, existing.cv_file);
    if (!cvPath) log(`WARNING: row ${makeRowId(companySlug, role)}: cv_file ${existing.cv_file} is missing`);
    else cvDate = localDate(statSync(cvPath).mtime);
  }
  if (existing) cvDate = keptCvDate(existing.cv_date ?? "", cvDate);
  const file = cvPath ? fileLink(dir, cvPath, "CV") : fileLink(dir, jobFile, "job");

  const applied = Boolean(existing?.applied);
  const nextEvent = existing?.next_event?.at ? { at: existing.next_event.at, kind: existing.next_event.kind || "interview" } : null;
  const row: TrackerRow = {
    id: makeRowId(companySlug, role),
    company_slug: companySlug,
    company,
    role,
    link,
    salary_range: existing?.salary_range ?? "",
    applied,
    applied_date: deriveAppliedDate(applied, existing?.applied_date ?? "", runDate),
    cv_date: cvDate,
    status: deriveStatus(applied, (existing?.status || "draft").toLowerCase()),
    file,
    comments: existing?.comments ?? "",
    location: existing?.location ?? "",
    cancel_reason: existing?.cancel_reason ?? "",
    compensation_notes: existing?.compensation_notes ?? "",
    next_event: nextEvent,
    stage: existing?.stage ?? "",
    stage_dates: { ...(existing?.stage_dates ?? {}) },
    cv_revision: String(existing?.cv_revision ?? ""),
    positioning: existing?.positioning ?? "",
    claim_ids: (existing?.claim_ids ?? []).map(String),
  };
  for (const name of ATTRIBUTION_FIELDS) {
    const value = existing?.[name];
    if (value !== undefined && value !== null && value !== "") (row as Record<string, unknown>)[name] = value;
  }
  if (existing?.cv_file) row.cv_file = existing.cv_file;
  if (existing?.favorite) row.favorite = true;
  return row;
}

const byCompanyAndRole = (a: TrackerRow, b: TrackerRow) => {
  const ka = [(a.company ?? "").toLowerCase(), (a.role ?? "").toLowerCase()];
  const kb = [(b.company ?? "").toLowerCase(), (b.role ?? "").toLowerCase()];
  for (let i = 0; i < 2; i++) if (ka[i] !== kb[i]) return ka[i]! < kb[i]! ? -1 : 1;
  return 0;
};

function mdLink(label: string, target: string): string {
  return `[${label}](${target})`;
}

/** tracker.md, the export. */
export function renderTrackerMarkdown(rows: TrackerRow[]): string {
  const header = `# Applications tracker

Scanned from \`applications/\` — one row per job description on disk.

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
`;
  const body = [...rows].sort(byCompanyAndRole).map((row) => {
    const link = row.link?.url ? mdLink(row.link.label ?? "", row.link.url) : "—";
    const file = row.file?.path ? mdLink(row.file.label || row.file.kind || "", row.file.path) : "—";
    const cells = [
      row.company,
      row.role,
      link,
      row.salary_range ?? "",
      row.applied ? "[X]" : "[ ]",
      row.applied_date ?? "",
      row.cv_date ?? "",
      row.status ?? "draft",
      file,
      row.comments ?? "",
    ];
    return `| ${cells.join(" | ")} |`;
  });
  const notes = `
## Notes

- **Applied date** — when you submitted the application. Auto-filled on tracker update when **Applied** is checked and the date was empty.
- **CV date** — the date of the row's CV file (prep date, not submit date). A later file date does not replace a date already stored.
- **Status:** \`draft\` / \`submitted\` / \`interview\` / \`offer\` / \`rejected\` / \`withdrawn\` / \`expired\` (position closed before I applied). Sticky statuses are not clobbered by Applied.
- **File** — the CV in \`cv_file\`; links to the saved job description when no CV is assigned.
- **cv_file** (tracker.json only) — the CV sent for this row, a path under \`applications/\`. Set with \`npm run applications:cv -- set\`, the dashboard, or the \`mark-sent\` skill. The scan never guesses it.
- **Comments** — free-form notes (e.g. why skipped); preserved on re-scan.
- **Link** is taken from the job file when present; otherwise the previous tracker value is kept.
- **Salary Range** — compensation from the posting or your notes; preserved on re-scan.
- Canonical store: \`applications/tracker.json\`. This markdown file is a generated export.
- Dashboard: \`npm run applications\` → http://127.0.0.1:8765/
- Re-scan: \`npm run applications:scan\`
`;
  return `${header}${body.join("\n")}\n${notes}`;
}

function readOldRows(dir: string): TrackerRow[] {
  const path = trackerPath(dir);
  if (!existsSync(path)) return [];
  return ((JSON.parse(readFileSync(path, "utf8")) as Partial<Tracker>).rows ?? []) as TrackerRow[];
}

/**
 * Rescans applications/ and rewrites tracker.json and tracker.md. A row whose
 * job file is gone is kept (marked `missing_source`) with a WARNING; `prune`
 * drops such rows that hold no user state, `pruneWithState` the rest too.
 */
export function updateTracker(dir: string, options: ScanOptions = {}): Tracker {
  const log = options.log ?? ((line: string) => console.log(line));
  const runDate = options.date ?? today();
  const oldRows = readOldRows(dir);
  const existing = new Map<string, TrackerRow>();
  for (const row of oldRows) existing.set(keyOf(row.company ?? "", row.role ?? ""), row);

  const rows: TrackerRow[] = [];
  const matched = new Set<string>();
  const companies = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort()
    : [];
  for (const slug of companies) {
    const jobFiles = listJobFiles(join(dir, slug, "job"));
    for (const jobFile of jobFiles) {
      rows.push(scanJobFile(dir, slug, jobFile, existing, runDate, jobFiles.length, matched, log));
    }
  }

  const scanned = rows.length;
  for (const old of oldRows) {
    if (matched.has(keyOf(old.company ?? "", old.role ?? ""))) continue;
    const id = old.id || makeRowId(old.company_slug ?? "", old.role ?? "");
    const slug = old.company_slug || id.split("::")[0];
    const where = `no job file under applications/${slug}/job`;
    const stateful = hasUserState(old);
    if (options.prune && (options.pruneWithState || !stateful)) {
      log(`WARNING: dropping row ${id} (${where}; --prune)`);
      continue;
    }
    const hint = stateful ? "has your state; needs --prune --prune-with-state to drop" : "--prune drops it";
    log(`WARNING: kept row ${id} (${where}; ${hint})`);
    rows.push({ ...old, missing_source: true });
  }

  const tracker: Tracker = { version: TRACKER_VERSION, generated_at: runDate, rows: rows.sort(byCompanyAndRole) };
  writeFileSync(applicationsFolder(dir).trackerExport, renderTrackerMarkdown(rows));
  writeFileSync(trackerPath(dir), `${JSON.stringify(tracker, null, 2)}\n`);
  log(`Rows: ${oldRows.length} before, ${rows.length} after (${scanned} scanned)`);
  const noCv = rows.filter(rowNeedsCv).map((row) => row.id);
  if (noCv.length) {
    log(`NO CV: ${noCv.length} applied row(s) have no CV assigned (npm run applications:cv -- set <row-id> <file>):`);
    for (const id of noCv) log(`  ${id}`);
  }
  if (rows.length !== scanned) log("If this checkout lacks some application folders, run the scan in the main checkout instead.");
  return tracker;
}

/** Where deleted drafts' job files go, inside applications/; the scan skips dot folders. */
export const DELETED_FOLDER = ".deleted";

/** Only a draft that never went out may be deleted. */
export function canDelete(row: Pick<TrackerRow, "status" | "applied">): boolean {
  return (row.status || "draft") === "draft" && !row.applied;
}

/**
 * Deletes a draft row: moves its job files to `.deleted/<company>/job/`, drops
 * the row and rescans. A file already there is kept; the new one gets a number.
 * Returns the moved files' new paths under applications/.
 */
export function deleteDraft(dir: string, id: string, options: ScanOptions = {}): string[] {
  const tracker = readTracker(dir);
  const row = findRow(tracker, id);
  if (!row) throw new TrackerError(`unknown row: ${id}`);
  if (!canDelete(row)) throw new TrackerError("only a draft that was not applied to can be deleted");
  const slug = rowSlug(row);
  const target = join(dir, DELETED_FOLDER, slug, "job");
  const moved: string[] = [];
  for (const path of listJobFiles(join(dir, slug, "job"))) {
    if (makeRowId(slug, roleFromJobFile(path)) !== id) continue;
    const name = path.slice(path.lastIndexOf(sep) + 1);
    let to = join(target, name);
    for (let n = 2; existsSync(to); n++) to = join(target, `${stem(name)} (${n})${extname(name)}`);
    mkdirSync(target, { recursive: true });
    renameSync(path, to);
    moved.push(relative(dir, to).split(sep).join("/"));
  }
  writeTracker(dir, { ...tracker, rows: tracker.rows.filter((other) => other.id !== id) });
  updateTracker(dir, options);
  return moved;
}
