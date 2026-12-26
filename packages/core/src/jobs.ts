import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Citation } from "./bank-v3/context.ts";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./entity-file.ts";
import { resolveDataRoot } from "./data-root.ts";
import { dataFolder, resultFolder } from "./data-folder.ts";

/**
 * Saved jobs and their checks in the data folder. A job is a Markdown entity
 * file (entity-file.ts); a check is JSON, because its citations have structure.
 *
 *   jobs/JOB-<slug>.md            a saved posting. The body has two parts: "# Original posting"
 *                                 (the employer's text, word for word: what the check reads) and,
 *                                 after the first check, "# Requirements found by the check"
 *                                 (R1, R2 ... under Must-have and Nice-to-have, then the duties, the
 *                                 role's and the company's stack and the interview steps, not rated).
 *                                 Older files have one "Stack" section, or keep the list in the
 *                                 frontmatter and the bare posting as the body; all are read.
 *   gaps/v3/GAP-<job>-R<n>.json   one requirement of a saved job the bank does not
 *                                 (or only partly) show, with Gap Checker's reasoning
 *   fits/v3/FIT-<job>.json        the job's fit matrix from its latest check: every
 *                                 requirement's verdict and the evidence it cites
 */

export type JobRequirement = { id: string; requirement: string; need: "must" | "nice" };

export type Job = {
  id: string;
  title: string;
  company?: string;
  url?: string;
  /** Date saved, YYYY-MM-DD. */
  saved: string;
  /** Fixed by the job's first check, so every later check rates the same lines. */
  requirements?: JobRequirement[];
  posting: string;
} & JobContext;

/** What the posting says beside its requirements. Read with them, or again by `jobs context`. Not rated. */
export type JobContext = {
  duties?: string[];
  /** Technologies tied to this job or its team, also the ones a requirement asks for. */
  roleStack?: string[];
  /** Technologies the posting names only for the company or its whole platform. */
  companyStack?: string[];
  /** The hiring steps in order. Empty: the posting describes none. Undefined: not looked for yet. */
  interview?: string[];
  /** Older checks only: role and company technologies in one list. */
  stack?: string[];
};

export type GapStatus = "open" | "closed";

export type Gap = {
  id: string;
  /** The saved job it came from. */
  job: string;
  /** The job's requirement id, R1, R2 ... */
  ref: string;
  requirement: string;
  /** How the posting ranks it. */
  need: "must" | "nice";
  verdict: "gap" | "partial";
  status: GapStatus;
  /** Date first found, YYYY-MM-DD. */
  found: string;
  /** Date of the latest check that still found it. */
  checked: string;
  /** The evidence the check read for this verdict. */
  citations: Citation[];
  reasoning: string;
};

const JOB_ORDER = ["title", "company", "url", "saved"] as const;

export function jobsDir(dataRoot: string = resolveDataRoot()): string {
  return dataFolder(dataRoot).jobs;
}

export const gapsDir = (dataRoot: string = resolveDataRoot()) => resultFolder(dataFolder(dataRoot).gaps);
export const fitsDir = (dataRoot: string = resolveDataRoot()) => resultFolder(dataFolder(dataRoot).fits);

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

const POSTING_HEADING = "# Original posting";
const FOUND_HEADING = "# Requirements found by the check";
const FOUND_NOTE =
  "Made by the check's model call from the posting above; not the employer's words. Fix lines with `npm run jobs -- requirements`. The check rates these lines, by id.";
const SECTIONS = { must: "## Must-have", nice: "## Nice-to-have", duties: "## Duties (not rated)",
  roleStack: "## Role stack (not rated)", companyStack: "## Company stack (not rated)", stack: "## Stack (not rated)", interview: "## Interview process (not rated)" } as const;
const CONTEXT_KEYS = ["duties", "roleStack", "companyStack", "stack", "interview"] as const;
const NO_INTERVIEW = "Not described in the posting.";

/** One line of text: a list item never spans lines. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The job file's body: the original posting, then what the check found. */
export function jobBody(job: Job): string {
  const parts = [`${POSTING_HEADING}\n\n${job.posting.trim()}`];
  const requirements = job.requirements ?? [];
  if (requirements.length || job.interview || CONTEXT_KEYS.some((k) => job[k]?.length)) {
    const section = (heading: string, items: string[]) => (items.length ? [`${heading}\n\n${items.join("\n")}`] : []);
    parts.push(
      [
        FOUND_HEADING,
        FOUND_NOTE,
        ...section(SECTIONS.must, requirements.filter((r) => r.need === "must").map((r) => `- ${r.id}: ${oneLine(r.requirement)}`)),
        ...section(SECTIONS.nice, requirements.filter((r) => r.need === "nice").map((r) => `- ${r.id}: ${oneLine(r.requirement)}`)),
        ...CONTEXT_KEYS.flatMap((k) => section(SECTIONS[k], k === "interview" && job.interview?.length === 0 ? [NO_INTERVIEW] : (job[k] ?? []).map((d) => `- ${oneLine(d)}`))),
      ].join("\n\n"),
    );
  }
  return parts.join("\n\n");
}

type BodyParts = Pick<Job, "posting" | "requirements"> & JobContext;

/** Reads a body that jobBody wrote; undefined for an older file whose body is the bare posting. */
export function parseJobBody(body: string): BodyParts | undefined {
  if (!body.startsWith(`${POSTING_HEADING}\n`)) return undefined;
  const marker = `\n${FOUND_HEADING}\n`;
  const at = body.lastIndexOf(marker);
  if (at < 0) return { posting: body.slice(POSTING_HEADING.length).trim() };
  const posting = body.slice(POSTING_HEADING.length, at).trim();
  const requirements: JobRequirement[] = [];
  const context: JobContext = {};
  let current: keyof typeof SECTIONS | undefined;
  for (const line of body.slice(at + marker.length).split("\n")) {
    const heading = (Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).find((k) => SECTIONS[k] === line.trim());
    if (heading) {
      current = heading;
      // The section without steps says the posting describes none.
      if (heading === "interview") context.interview = [];
      continue;
    }
    const item = /^- (.*)$/.exec(line.trim())?.[1];
    if (!item || !current) continue;
    if (current !== "must" && current !== "nice") (context[current] ??= []).push(item);
    else {
      const m = /^(R\d+): (.*)$/.exec(item);
      if (m) requirements.push({ id: m[1]!, requirement: m[2]!, need: current });
    }
  }
  // By id, so a list keeps its order across the Must-have / Nice-to-have split.
  requirements.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return {
    posting,
    requirements: requirements.length ? requirements : undefined,
    ...context,
  };
}

export function jobToEntity(job: Job): EntityFile {
  return {
    id: job.id,
    kind: "job",
    fields: { title: job.title, company: job.company ?? "", url: job.url ?? "", saved: job.saved },
    body: jobBody(job),
  };
}

export function entityToJob(entity: EntityFile): Job {
  const { fields } = entity;
  const head = {
    id: entity.id,
    title: text(fields, "title") ?? entity.id,
    company: text(fields, "company"),
    url: text(fields, "url"),
    saved: text(fields, "saved") ?? "",
  };
  const parts = parseJobBody(entity.body);
  if (parts) return { ...head, ...parts };
  // An older file: the list in the frontmatter, the body the bare posting.
  return {
    ...head,
    requirements: requirementsOf(fields),
    duties: list(fields, "duties"),
    stack: list(fields, "stack"),
    posting: entity.body,
  };
}

function requirementsOf(fields: Fields): JobRequirement[] | undefined {
  const map = fields.requirements;
  if (!map || typeof map !== "object" || Array.isArray(map)) return undefined;
  const nice = new Set(list(fields, "nice") ?? []);
  return Object.entries(map).map(([id, requirement]) => ({ id, requirement, need: nice.has(id) ? "nice" : "must" }));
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

export function readGaps(dir: string = gapsDir()): Gap[] {
  return readResults<Gap>(dir, "GAP-");
}

export function gapId(jobId: string, ref: string): string {
  return `GAP-${jobId.replace(/^JOB-/, "")}-${ref}`;
}

export type FoundGap = Pick<Gap, "ref" | "requirement" | "need" | "verdict" | "reasoning" | "citations">;

export type GapWrite = { written: Gap[]; removed: string[]; kept: string[] };

/**
 * Records one check of a saved job. Each requirement it found missing or
 * partial becomes (or updates) the gap file named by the job and the
 * requirement's ref; a gap seen before keeps its first-found date. Open gaps of this job that the check no longer
 * finds are removed: the bank now shows them. Closed gaps are never touched.
 */
export function writeJobGaps(jobId: string, found: FoundGap[], today: string, dir: string = gapsDir()): GapWrite {
  const seen = new Set<string>();

  for (const item of found) {
    const id = gapId(jobId, item.ref);
    if (seen.has(id)) throw new Error(`${jobId}: requirement ${item.ref} found twice`);
    seen.add(id);
  }
  mkdirSync(dir, { recursive: true });
  const previous = new Map(readGaps(dir).filter((g) => g.job === jobId).map((g) => [g.id, g]));
  const result: GapWrite = { written: [], removed: [], kept: [] };
  for (const item of found) {
    const id = gapId(jobId, item.ref);
    const old = previous.get(id);
    const before = old?.need === item.need && old.requirement === item.requirement ? old : undefined;
    if (before?.status === "closed") {
      result.kept.push(id);
      continue;
    }
    const gap: Gap = {
      id,
      job: jobId,
      ref: item.ref,
      requirement: item.requirement,
      need: item.need,
      verdict: item.verdict,
      status: "open",
      found: before?.found || today,
      checked: today,
      citations: item.citations,
      reasoning: item.reasoning,
    };
    saveResult(dir, gap);
    result.written.push(gap);
  }

  for (const [id, gap] of previous) {
    if (seen.has(id)) continue;
    if (gap.status === "closed") result.kept.push(id);
    else {
      unlinkSync(join(dir, id + ".json"));
      result.removed.push(id);
    }
  }
  return result;
}

// ---------------------------------------------------------------- fits

export type FitVerdict = "strong" | "partial" | "gap";

/** One requirement of a saved job, as its latest check rated it. */
export type FitLine = {
  /** The job's requirement id, R1, R2 ... */
  ref: string;
  verdict: FitVerdict;
  /** The evidence that backs a strong or partial line, or states a gap's limitation. */
  citations: Citation[];
  reasoning: string;
};

/**
 * A saved job's fit matrix: the latest check of every requirement, strong
 * lines included (gaps/ keeps only the gap and partial ones).
 */
export type Fit = {
  id: string;
  job: string;
  /** Date of the check, YYYY-MM-DD. */
  checked: string;
  model?: string;
  summary: string;
  /** Digests of the requirement list and the bank facts this check read. */
  input: { requirements: string; evidence: string };
  staleEvidence?: boolean;
  /** In the job's requirement order. */
  lines: FitLine[];
};

export function fitId(jobId: string): string {
  return `FIT-${jobId.replace(/^JOB-/, "")}`;
}

function readResults<T>(dir: string, prefix: string): T[] {
  return existsSync(dir) ? readdirSync(dir).filter(name => name.startsWith(prefix) && name.endsWith(".json")).sort()
    .map(name => JSON.parse(readFileSync(join(dir, name), "utf8"))) : [];
}

function saveResult(dir: string, result: Fit | Gap) {
  const path = join(dir, result.id + ".json");
  writeFileSync(path, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  return path;
}

export function requirementDigest(job: Pick<Job, "requirements">) {
  return createHash("sha256").update(JSON.stringify(job.requirements?.map(r => [r.id, r.requirement, r.need]) ?? [])).digest("hex");
}

export function readFit(jobId: string, dir: string = fitsDir()): Fit | undefined {
  const path = join(dir, fitId(jobId) + ".json");
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

/** Replaces the job's fit with this check's. */
export function writeFit(fit: Fit, dir: string = fitsDir()): string {
  mkdirSync(dir, { recursive: true });
  return saveResult(dir, fit);
}

// ---------------------------------------------------------------- a job's fit, line by line

/** One requirement of a saved job with its latest verdict. */
export type JobFitRow = {
  ref: string;
  requirement: string;
  need: "must" | "nice";
  /** Undefined when the latest check did not rate this line (the list changed since). */
  verdict?: FitVerdict;
  citations: Citation[];
  reasoning: string;
  /** The gap file of a gap or partial line, if any. */
  gap?: { id: string; status: GapStatus };
};

export type FitCounts = Record<FitVerdict, number> & {
  /** Must-have requirements rated strong, of all must-haves. */
  mustStrong: number;
  musts: number;
};

export type JobFit = {
  checked: string;
  model?: string;
  summary: string;
  /** True when the requirement list changed after this check: check again. */
  stale: boolean;
  rows: JobFitRow[];
  counts: FitCounts;
};

export function fitCounts(rows: Pick<JobFitRow, "verdict" | "need">[]): FitCounts {
  const counts: FitCounts = { strong: 0, partial: 0, gap: 0, mustStrong: 0, musts: 0 };
  for (const row of rows) {
    if (row.verdict) counts[row.verdict]++;
    if (row.need === "must") {
      counts.musts++;
      if (row.verdict === "strong") counts.mustStrong++;
    }
  }
  return counts;
}

/**
 * A saved job's requirement list joined with its latest fit and its gap files:
 * one row per requirement, in the list's order, and the counts of those rows.
 * Every page and command that shows a fit uses this. A job saved before
 * requirement lists shows the check's own lines, as must-haves.
 */
export function jobFit(job: Pick<Job, "id" | "requirements">, fit: Fit, gaps: Gap[]): JobFit {
  const lines = new Map(fit.lines.map((l) => [l.ref, l]));
  const gapByRef = new Map(gaps.filter((g) => g.job === job.id).map((g) => [g.ref, g]));
  const requirements = job.requirements ?? fit.lines.map((l) => ({ id: l.ref, requirement: l.ref, need: "must" as const }));
  const rows = requirements.map((r): JobFitRow => {
    const line = lines.get(r.id);
    const gap = line && line.verdict !== "strong" ? gapByRef.get(r.id) : undefined;
    return {
      ref: r.id,
      requirement: r.requirement,
      need: r.need,
      ...(line ? { verdict: line.verdict } : {}),
      citations: line?.citations ?? [],
      reasoning: line?.reasoning ?? "",
      ...(gap ? { gap: { id: gap.id, status: gap.status } } : {}),
    };
  });
  const refs = new Set(requirements.map((r) => r.id));
  const stale = !!fit.staleEvidence || requirementDigest(job) !== fit.input.requirements || rows.some((r) => !r.verdict) || fit.lines.some((l) => !refs.has(l.ref));
  return { checked: fit.checked, ...(fit.model ? { model: fit.model } : {}), summary: fit.summary, stale, rows, counts: fitCounts(rows) };
}
