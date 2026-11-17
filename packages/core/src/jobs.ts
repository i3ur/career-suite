import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./bank-v2/file.ts";
import { resolveDataRoot } from "./data-root.ts";

/**
 * Saved jobs and the gap list in the data folder (roadmap 1.2). Same file
 * shape as Bank v2: YAML frontmatter, then a Markdown body.
 *
 *   jobs/JOB-<slug>.md            a saved posting; the body is the posting text
 *   gaps/GAP-<job>-<req>.md       one requirement of a saved job the bank does not
 *                                 (or only partly) show; the body is Gap Checker's reasoning
 *
 * gaps/ also holds older `kind: backlog` items carried over from the old bank;
 * readGaps skips them.
 */

export type Job = {
  id: string;
  title: string;
  company?: string;
  url?: string;
  /** Date saved, YYYY-MM-DD. */
  saved: string;
  posting: string;
};

export type GapStatus = "open" | "closed";

export type Gap = {
  id: string;
  /** The saved job it came from. */
  job: string;
  requirement: string;
  /** How the posting ranks it. */
  need: "must" | "nice";
  verdict: "gap" | "partial";
  status: GapStatus;
  /** Date first found, YYYY-MM-DD. */
  found: string;
  /** Date of the latest check that still found it. */
  checked: string;
  /** Claims that partly back a partial gap. */
  claims?: string[];
  reasoning: string;
};

const JOB_ORDER = ["title", "company", "url", "saved"] as const;
const GAP_ORDER = ["job", "requirement", "need", "verdict", "status", "found", "checked", "claims"] as const;

export function jobsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "jobs");
}

export function gapsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "gaps");
}

/** Upper-case words joined by hyphens, at most `max` characters, cut at a word end. */
export function slug(text: string, max = 40): string {
  const words = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  let out = "";
  for (const word of words) {
    const next = out ? `${out}-${word}` : word;
    if (next.length > max) break;
    out = next;
  }
  return out || words[0]?.slice(0, max) || "X";
}

function text(fields: Fields, key: string): string | undefined {
  const value = fields[key];
  return typeof value === "string" ? value : undefined;
}

function list(fields: Fields, key: string): string[] | undefined {
  const value = fields[key];
  return Array.isArray(value) ? value : typeof value === "string" ? [value] : undefined;
}

function entityFiles(dir: string): { path: string; entity: EntityFile }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    // By id, so JOB-X sorts before JOB-X-2 (a plain sort puts "-" before ".md").
    .map((name) => name.slice(0, -3))
    .sort()
    .map((id) => `${id}.md`)
    .map((name) => {
      const path = join(dir, name);
      return { path, entity: parseEntityFile(readFileSync(path, "utf8")) };
    });
}

// ---------------------------------------------------------------- jobs

export function jobToEntity(job: Job): EntityFile {
  return {
    id: job.id,
    kind: "job",
    fields: { title: job.title, company: job.company ?? "", url: job.url ?? "", saved: job.saved },
    body: job.posting,
  };
}

export function entityToJob(entity: EntityFile): Job {
  const { fields } = entity;
  return {
    id: entity.id,
    title: text(fields, "title") ?? entity.id,
    company: text(fields, "company"),
    url: text(fields, "url"),
    saved: text(fields, "saved") ?? "",
    posting: entity.body,
  };
}

export function readJobs(dir: string = jobsDir()): Job[] {
  return entityFiles(dir)
    .filter(({ entity }) => entity.kind === "job")
    .map(({ entity }) => entityToJob(entity));
}

export function readJob(id: string, dir: string = jobsDir()): Job | undefined {
  const path = join(dir, `${id}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "job" ? entityToJob(entity) : undefined;
}

export function writeJob(job: Job, dir: string = jobsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${job.id}.md`);
  writeFileSync(path, serializeEntity(jobToEntity(job), { fieldOrder: JOB_ORDER }));
  return path;
}

/**
 * Saves a posting as a job. The same URL, or the same text, returns the job
 * already saved instead of a copy. A new id is JOB- plus the title (and
 * company), with -2, -3 ... when that id is taken.
 */
export function saveJob(
  input: { title: string; company?: string; url?: string; posting: string; saved: string },
  dir: string = jobsDir(),
): { job: Job; created: boolean } {
  const posting = input.posting.trim();
  const existing = readJobs(dir).find((job) => (input.url && job.url === input.url) || job.posting.trim() === posting);
  if (existing) return { job: existing, created: false };

  const base = `JOB-${slug([input.company, input.title].filter(Boolean).join(" "), 48)}`;
  let id = base;
  for (let n = 2; existsSync(join(dir, `${id}.md`)); n++) id = `${base}-${n}`;
  const job: Job = { id, title: input.title, company: input.company, url: input.url, saved: input.saved, posting };
  writeJob(job, dir);
  return { job, created: true };
}

// ---------------------------------------------------------------- gaps

export function gapToEntity(gap: Gap): EntityFile {
  return {
    id: gap.id,
    kind: "gap",
    fields: {
      job: gap.job,
      requirement: gap.requirement,
      need: gap.need,
      verdict: gap.verdict,
      status: gap.status,
      found: gap.found,
      checked: gap.checked,
      claims: gap.claims ?? [],
    },
    body: gap.reasoning,
  };
}

export function entityToGap(entity: EntityFile): Gap {
  const { fields } = entity;
  return {
    id: entity.id,
    job: text(fields, "job") ?? "",
    requirement: text(fields, "requirement") ?? "",
    need: text(fields, "need") === "nice" ? "nice" : "must",
    verdict: text(fields, "verdict") === "partial" ? "partial" : "gap",
    status: text(fields, "status") === "closed" ? "closed" : "open",
    found: text(fields, "found") ?? "",
    checked: text(fields, "checked") ?? text(fields, "found") ?? "",
    claims: list(fields, "claims"),
    reasoning: entity.body,
  };
}

/** Every `kind: gap` file; older backlog items in the folder are skipped. */
export function readGaps(dir: string = gapsDir()): Gap[] {
  return entityFiles(dir)
    .filter(({ entity }) => entity.kind === "gap")
    .map(({ entity }) => entityToGap(entity));
}

export function gapId(jobId: string, requirement: string): string {
  return `GAP-${jobId.replace(/^JOB-/, "")}-${slug(requirement, 40)}`;
}

export type FoundGap = Pick<Gap, "requirement" | "need" | "verdict" | "reasoning" | "claims">;

export type GapWrite = { written: Gap[]; removed: string[]; kept: string[] };

/**
 * Records one check of a saved job. Each requirement it found missing or
 * partial becomes (or updates) a gap file; a requirement seen before keeps its
 * id and first-found date. Open gaps of this job that the check no longer
 * finds are removed: the bank now shows them. Closed gaps are never touched.
 */
export function writeJobGaps(jobId: string, found: FoundGap[], today: string, dir: string = gapsDir()): GapWrite {
  mkdirSync(dir, { recursive: true });
  const previous = new Map(readGaps(dir).filter((g) => g.job === jobId).map((g) => [g.id, g]));
  const result: GapWrite = { written: [], removed: [], kept: [] };
  const seen = new Set<string>();

  for (const item of found) {
    let id = gapId(jobId, item.requirement);
    for (let n = 2; seen.has(id); n++) id = `${gapId(jobId, item.requirement)}-${n}`;
    seen.add(id);
    const before = previous.get(id);
    if (before?.status === "closed") {
      result.kept.push(id);
      continue;
    }
    const gap: Gap = {
      id,
      job: jobId,
      requirement: item.requirement,
      need: item.need,
      verdict: item.verdict,
      status: "open",
      found: before?.found || today,
      checked: today,
      claims: item.verdict === "partial" && item.claims?.length ? item.claims : undefined,
      reasoning: item.reasoning,
    };
    writeFileSync(join(dir, `${id}.md`), serializeEntity(gapToEntity(gap), { fieldOrder: GAP_ORDER }));
    result.written.push(gap);
  }

  for (const [id, gap] of previous) {
    if (seen.has(id)) continue;
    if (gap.status === "closed") result.kept.push(id);
    else {
      unlinkSync(join(dir, `${id}.md`));
      result.removed.push(id);
    }
  }
  return result;
}
