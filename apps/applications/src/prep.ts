/**
 * Versioned interview prep packs: applications/<slug>/interview-packs/<role>/vN.md
 * from a tracker row, its job description and the Evidence Bank. The pack
 * cites bank ids and quotes bank facts; it invents none. `init` leaves an
 * existing version in place; `newVersion` writes the next vN from the bank again.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { dataFolder, dataRootOf, jobFit, readJobs, resultFolder, v3, type Job } from "@career/core";
import { currentFit, evaluationBank } from "@career/gap-checker";
import { renderPackV3, type Topic } from "./prep-v3.ts";
import { cleanUrl, listJobFiles, roleFromJobFile } from "./scan.ts";
import { findRow, readTracker, TrackerError, type TrackerRow } from "./tracker.ts";

export class PrepError extends Error {
  constructor(
    message: string,
    /** 1: bad input (unknown row, missing tracker); 2: the bank can't be read. */
    readonly code: 1 | 2,
  ) {
    super(message);
  }
}

export interface PrepPaths {
  /** applications/ in the data folder. */
  applications: string;
  /** The Evidence Bank. */
  bank: string;
  /** Saved jobs (`jobs save`); default: jobs/ beside applications/. */
  jobs?: string;
}

export interface PackResult {
  row_id: string;
  /** Path under the data folder. */
  pack_path: string;
  pack_version: number;
  created: boolean;
  exists: boolean;
  prompt: string;
  command: string;
}

const QUOTE_SECTIONS = new Set(["tasks", "our stack", "requirements", "preferred", "how we work with ai"]);
type Bullet = [section: string, text: string];

function packDirFor(dir: string, row: TrackerRow): string {
  const rolePart = row.id?.includes("::") ? row.id.split("::").slice(1).join("::") : "role";
  return join(dir, row.company_slug || "unknown", "interview-packs", rolePart);
}

const posix = (path: string) => path.split(sep).join("/");
const dataRel = (dir: string, path: string) => posix(relative(dirname(resolve(dir)), resolve(path)));

function pointerVersion(packDir: string): number | undefined {
  const pointer = join(packDir, "latest");
  if (!existsSync(pointer)) return undefined;
  for (const line of readFileSync(pointer, "utf8").split("\n")) {
    if (!line.startsWith("version:")) continue;
    const raw = line.slice("version:".length).trim();
    if (/^\d+$/.test(raw)) return Number(raw);
  }
  return undefined;
}

function currentVersion(packDir: string): number | undefined {
  const pointer = pointerVersion(packDir);
  if (pointer !== undefined) return pointer;
  if (!existsSync(packDir)) return undefined;
  const versions = readdirSync(packDir)
    .map((name) => /^v(\d+)\.md$/.exec(name)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
  return versions.at(-1);
}

function jobFileForRow(dir: string, row: TrackerRow): string | undefined {
  return listJobFiles(join(dir, row.company_slug ?? "", "job")).find((path) => roleFromJobFile(path) === row.role);
}

/** The job file itself when it is Markdown, else the Markdown file beside it whose title starts with the role. */
function readableMarkdownJd(jobFile: string | undefined, role: string): string | undefined {
  if (!jobFile) return undefined;
  if (extname(jobFile).toLowerCase() === ".md") return jobFile;
  const folder = dirname(jobFile);
  const matches = readdirSync(folder)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => ({ path: join(folder, name), title: roleFromJobFile(join(folder, name)) }))
    .filter(({ title }) => title === role || title.startsWith(`${role} `) || title.startsWith(`${role}(`))
    .sort((a, b) => a.title.length - b.title.length || (a.path < b.path ? -1 : 1));
  return matches[0]?.path;
}

function acceptedCv(companyDir: string): string {
  const pointer = join(companyDir, "accepted");
  if (!existsSync(pointer)) return "";
  const line = readFileSync(pointer, "utf8").split("\n").find((l) => l.startsWith("cv:"));
  return line ? line.slice(3).trim() : "";
}

/** Bullets under the JD headings the pack quotes (Requirements, Tasks ...). */
function quoteSections(mdPath: string | undefined): Bullet[] {
  if (!mdPath || !existsSync(mdPath)) return [];
  const bullets: Bullet[] = [];
  let section = "";
  let capture = false;
  for (const line of readFileSync(mdPath, "utf8").split(/\r\n|\r|\n/)) {
    const heading = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (heading) {
      const title = heading[2]!.trim();
      capture = QUOTE_SECTIONS.has(title.toLowerCase());
      section = capture ? title : "";
      continue;
    }
    if (capture && line.startsWith("- ")) bullets.push([section, line.slice(2).trim()]);
  }
  return bullets;
}

/**
 * The saved job (`jobs save`, `job-reqs`) for this row, when it has a
 * requirement list: the same posting link, or the same text as the JD file.
 */
export function savedJobFor(jobsDir: string, row: TrackerRow, jdFiles: (string | undefined)[]): Job | undefined {
  let jobs: Job[];
  try {
    jobs = readJobs(jobsDir);
  } catch {
    return undefined;
  }
  const url = row.link?.url;
  const texts = jdFiles
    .filter((path): path is string => !!path && extname(path).toLowerCase() === ".md" && existsSync(path))
    .map((path) => readFileSync(path, "utf8").trim());
  const matches = jobs.filter(
    (job) =>
      job.requirements?.length &&
      ((url && job.url && (job.url === url || cleanUrl(job.url) === url)) || texts.includes(job.posting.trim())),
  );
  if (matches.length > 1) throw new PrepError("Several saved jobs match this interview. Select a unique posting first.", 1);
  return matches[0];
}

interface HeadInput {
  row: TrackerRow;
  version: number;
  jobFile?: string;
  jdText?: string;
  companyDir: string;
}

/** The pack's title, tracker lines and interview date. */
function packHead({ row, version, jobFile, jdText, companyDir }: HeadInput): string[] {
  const slug = row.company_slug ?? "";
  const company = row.company ?? "";
  const role = row.role ?? "";
  const when = row.next_event?.at || "unknown";
  const companyRel = (path: string) => posix(relative(resolve(companyDir), resolve(path)));
  const jdRel = jobFile ? companyRel(jobFile) : "";
  const jdTextRel = jdText ? companyRel(jdText) : "";
  let cvPath = row.file?.path ?? "";
  if (cvPath.startsWith(`${slug}/`)) cvPath = cvPath.slice(slug.length + 1);
  return [
    `# Interview prep pack — ${company} — ${role}`,
    "",
    `- **pack_version:** ${version}`,
    `- **row_id:** ${row.id ?? ""}`,
    `- **company_slug:** ${slug}`,
    `- **role:** ${role}`,
    `- **tracker_status:** ${row.status ?? ""}`,
    `- **next_event:** ${when}`,
    `- **jd:** ${jdRel}`,
    `- **jd_text:** ${jdTextRel}`,
    `- **cv:** ${cvPath}`,
    `- **accepted_cv:** ${acceptedCv(companyDir)}`,
    "",
    "## When",
    "",
    when,
    "",
  ];
}

function writePointer(packDir: string, version: number, rowId: string): void {
  writeFileSync(join(packDir, "latest"), ["kind: interview-pack", `version: ${version}`, `pack: v${version}.md`, `row_id: ${rowId}`, ""].join("\n"));
}

const prepCommand = (row: TrackerRow) => `npm run --silent applications:prep -- init --row-id ${row.id ?? ""}`;

export function buildPrompt(row: TrackerRow, packRel: string): string {
  const when = row.next_event?.at || "unspecified date";
  return (
    `Prepare me for the ${row.company} ${row.role} interview on ${when}. ` +
    `Use the interview-prep skill. Company folder: applications/${row.company_slug ?? ""}/. ` +
    `Tracker row: ${row.id ?? ""}. ` +
    `Pack: ${packRel}. ` +
    `Command: ${prepCommand(row)}`
  );
}

function rowFor(dir: string, rowId: string): TrackerRow {
  let row: TrackerRow | undefined;
  try {
    row = findRow(readTracker(dir), rowId);
  } catch (error) {
    if (error instanceof TrackerError) throw new PrepError(error.message, 1);
    throw error;
  }
  if (!row) throw new PrepError(`unknown row ${rowId}`, 1);
  return row;
}

/** Writes the pack for a row (or finds the current one); `newVersion` writes the next vN. */
export function initPack(paths: PrepPaths, row: TrackerRow, options: { newVersion?: boolean } = {}): PackResult {
  const dir = paths.applications;
  const companyDir = join(dir, row.company_slug ?? "");
  const packDir = packDirFor(dir, row);
  const current = currentVersion(packDir);
  let version: number;
  let created = false;
  if (current !== undefined && !options.newVersion) {
    version = current;
    if (pointerVersion(packDir) === undefined) writePointer(packDir, version, row.id ?? "");
  } else {
    version = current !== undefined ? current + 1 : 1;
    let bank;
    try { bank = v3.readBankV3(paths.bank); }
    catch (error) { throw new PrepError(String(error), 2); }
    const jobFile = jobFileForRow(dir, row);
    const jdText = readableMarkdownJd(jobFile, row.role ?? "");
    const job = savedJobFor(paths.jobs ?? dataFolder(dataRootOf(dir)).jobs, row, [jdText, jobFile]);
    const text = interviewPack(bank, { row, version, jobFile, jdText, companyDir }, dataRootOf(dir), job);
    mkdirSync(packDir, { recursive: true });
    writeFileSync(join(packDir, "v" + version + ".md"), text, { flag: "wx", mode: 0o600 });
    writePointer(packDir, version, row.id ?? "");
    created = true;
  }
  const packPath = join(packDir, `v${version}.md`);
  if (!existsSync(packPath)) throw new PrepError(`missing pack file ${packPath}`, 1);
  const packRel = dataRel(dir, packPath);
  return {
    row_id: row.id ?? "",
    pack_path: packRel,
    pack_version: version,
    created,
    exists: true,
    prompt: buildPrompt(row, packRel),
    command: prepCommand(row),
  };
}

/** Where the current pack is, without writing anything. */
export function packPath(paths: PrepPaths, row: TrackerRow): PackResult {
  const packDir = packDirFor(paths.applications, row);
  const version = currentVersion(packDir) ?? 1;
  const path = join(packDir, `v${version}.md`);
  const packRel = dataRel(paths.applications, path);
  return {
    row_id: row.id ?? "",
    pack_path: packRel,
    pack_version: version,
    created: false,
    exists: existsSync(path),
    prompt: buildPrompt(row, packRel),
    command: prepCommand(row),
  };
}

export function packForRowId(paths: PrepPaths, rowId: string, command: "init" | "prompt" | "path", options: { newVersion?: boolean } = {}): PackResult {
  const row = rowFor(paths.applications, rowId);
  return command === "init" ? initPack(paths, row, options) : packPath(paths, row);
}

/** The dashboard's Prepare button: the pack, and applications/<slug>/interview-prep-request.md with the prompt. */
export function prepareRow(paths: PrepPaths, row: TrackerRow): PackResult & { request_path: string; pack_url: string } {
  const result = initPack(paths, row);
  const request = join(paths.applications, row.company_slug || "unknown", "interview-prep-request.md");
  mkdirSync(dirname(request), { recursive: true });
  writeFileSync(
    request,
    "# Interview prep request\n\n" +
      `${result.prompt}\n\n` +
      "Leave `interview-prep.md` and `interview-prep-*.md` outside `interview-packs/` in place.\n" +
      "Leave `accepted` and CV files in place.\n",
  );
  const packAbs = join(dirname(resolve(paths.applications)), result.pack_path);
  return {
    ...result,
    request_path: dataRel(paths.applications, request),
    pack_url: `/files/${posix(relative(resolve(paths.applications), packAbs))}`,
  };
}

/** The pack's text: the job's requirements with the facts for each one. A current fit check chooses them, else shared words. */
function interviewPack(bank: v3.Snapshot, input: HeadInput, dataRoot: string, job?: Job): string {
  const topics: Topic[] = job
    ? (job.requirements ?? [])
        .map((r) => ({ section: r.need === "must" ? "Must-have" : "Nice-to-have", ref: r.id, text: r.requirement }))
        .sort((a, b) => Number(a.section !== "Must-have") - Number(b.section !== "Must-have"))
    : quoteSections(input.jdText).map(([section, text]) => ({ section, text }));
  const source = job
    ? `Requirements from the saved job \`jobs/${job.id}.md\`.`
    : topics.length
      ? "Requirements quoted from the job description. There is no saved job with a requirement list."
      : "There is no saved job with a requirement list, and no requirements to quote from the job description.";
  const fits = resultFolder(dataFolder(dataRoot).fits);
  const fit = job && currentFit(job.id, { fitsDir: () => fits }, evaluationBank(bank));
  return renderPackV3({ head: packHead(input), bank, topics, source, duties: job?.duties, fit: job && fit && jobFit(job, fit, []) });
}
