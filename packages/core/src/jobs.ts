import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./bank-v2/file.ts";
import { resolveDataRoot } from "./data-root.ts";

/**
 * Saved jobs and the gap list in the data folder (roadmap 1.2). Same file
 * shape as Bank v2: YAML frontmatter, then a Markdown body.
 *
 *   jobs/JOB-<slug>.md            a saved posting; the body is the posting text.
 *                                 Its first check fixes its requirement list (R1, R2 ...)
 *   gaps/GAP-<job>-R<n>.md        one requirement of a saved job the bank does not
 *                                 (or only partly) show; the body is Gap Checker's reasoning
 *   fits/FIT-<job>.md             the job's fit matrix from its latest check (roadmap 1.3):
 *                                 every requirement's verdict and the Claims that back it;
 *                                 the body holds each line's reasoning under `## R<n>`
 *
 * readGaps reads only `kind: gap` files.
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
  /** Read with the requirements: the role's duties and the technologies it names without asking for them. Not rated. */
  duties?: string[];
  stack?: string[];
  posting: string;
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
  /** Claims that partly back a partial gap. */
  claims?: string[];
  reasoning: string;
};

const JOB_ORDER = ["title", "company", "url", "saved", "requirements", "nice", "duties", "stack"] as const;
const GAP_ORDER = ["job", "ref", "requirement", "need", "verdict", "status", "found", "checked", "claims"] as const;

export function jobsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "jobs");
}

export function gapsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "gaps");
}

export function fitsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "fits");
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
    fields: {
      title: job.title,
      company: job.company ?? "",
      url: job.url ?? "",
      saved: job.saved,
      // R1: text, R2: text ...; `nice` lists the ids that are nice-to-have, the rest are musts.
      requirements: Object.fromEntries((job.requirements ?? []).map((r) => [r.id, r.requirement])),
      nice: (job.requirements ?? []).filter((r) => r.need === "nice").map((r) => r.id),
      duties: job.duties ?? [],
      stack: job.stack ?? [],
    },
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

export function gapToEntity(gap: Gap): EntityFile {
  return {
    id: gap.id,
    kind: "gap",
    fields: {
      job: gap.job,
      ref: gap.ref,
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
    ref: text(fields, "ref") ?? "",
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

/** Every `kind: gap` file. */
export function readGaps(dir: string = gapsDir()): Gap[] {
  return entityFiles(dir)
    .filter(({ entity }) => entity.kind === "gap")
    .map(({ entity }) => entityToGap(entity));
}

export function gapId(jobId: string, ref: string): string {
  return `GAP-${jobId.replace(/^JOB-/, "")}-${ref}`;
}

export type FoundGap = Pick<Gap, "ref" | "requirement" | "need" | "verdict" | "reasoning" | "claims">;

export type GapWrite = { written: Gap[]; removed: string[]; kept: string[] };

/**
 * Records one check of a saved job. Each requirement it found missing or
 * partial becomes (or updates) the gap file named by the job and the
 * requirement's ref; a gap seen before keeps its first-found date. Open gaps of this job that the check no longer
 * finds are removed: the bank now shows them. Closed gaps are never touched.
 */
export function writeJobGaps(jobId: string, found: FoundGap[], today: string, dir: string = gapsDir()): GapWrite {
  mkdirSync(dir, { recursive: true });
  const previous = new Map(readGaps(dir).filter((g) => g.job === jobId).map((g) => [g.id, g]));
  const result: GapWrite = { written: [], removed: [], kept: [] };
  const seen = new Set<string>();

  for (const item of found) {
    const id = gapId(jobId, item.ref);
    if (seen.has(id)) throw new Error(`${jobId}: requirement ${item.ref} found twice`);
    seen.add(id);
    const before = previous.get(id);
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

// ---------------------------------------------------------------- fits

export type FitVerdict = "strong" | "partial" | "gap";

/** One requirement of a saved job, as its latest check rated it. */
export type FitLine = {
  /** The job's requirement id, R1, R2 ... */
  ref: string;
  verdict: FitVerdict;
  /** Claims that back a strong or partial line; empty for a gap. */
  claims: string[];
  reasoning: string;
};

/**
 * A saved job's fit matrix: the latest check of every requirement, strong
 * lines included (gaps/ keeps only the gap and partial ones). A job CV uses
 * only the Claims it matched (`fitClaims`).
 */
export type Fit = {
  id: string;
  job: string;
  /** Date of the check, YYYY-MM-DD. */
  checked: string;
  model?: string;
  summary: string;
  /** In the job's requirement order. */
  lines: FitLine[];
};

const FIT_ORDER = ["job", "checked", "model", "summary", "verdicts", "claims"] as const;
const VERDICTS: readonly FitVerdict[] = ["strong", "partial", "gap"];

export function fitId(jobId: string): string {
  return `FIT-${jobId.replace(/^JOB-/, "")}`;
}

export function fitToEntity(fit: Fit): EntityFile {
  return {
    id: fit.id,
    kind: "fit",
    fields: {
      job: fit.job,
      checked: fit.checked,
      model: fit.model ?? "",
      summary: fit.summary,
      // R1: strong, R2: gap ...; claims lists the backing Claim ids of each line that has any, space-separated.
      verdicts: Object.fromEntries(fit.lines.map((l) => [l.ref, l.verdict])),
      claims: Object.fromEntries(fit.lines.filter((l) => l.claims.length).map((l) => [l.ref, l.claims.join(" ")])),
    },
    body: fit.lines.map((l) => `## ${l.ref}\n\n${l.reasoning.trim()}`).join("\n\n"),
  };
}

function map(fields: Fields, key: string): Record<string, string> {
  const value = fields[key];
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** The reasoning under each `## R<n>` heading of a fit's body. */
function reasoningByRef(body: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = body.split(/^## (R\d+)[ \t]*$/m);
  for (let i = 1; i < parts.length; i += 2) out.set(parts[i]!, parts[i + 1]!.trim());
  return out;
}

export function entityToFit(entity: EntityFile): Fit {
  const { fields } = entity;
  const verdicts = map(fields, "verdicts");
  const claims = map(fields, "claims");
  const reasoning = reasoningByRef(entity.body);
  return {
    id: entity.id,
    job: text(fields, "job") ?? "",
    checked: text(fields, "checked") ?? "",
    model: text(fields, "model"),
    summary: text(fields, "summary") ?? "",
    lines: Object.entries(verdicts).map(([ref, verdict]) => ({
      ref,
      verdict: VERDICTS.includes(verdict as FitVerdict) ? (verdict as FitVerdict) : "gap",
      claims: (claims[ref] ?? "").split(/\s+/).filter(Boolean),
      reasoning: reasoning.get(ref) ?? "",
    })),
  };
}

export function readFit(jobId: string, dir: string = fitsDir()): Fit | undefined {
  const path = join(dir, `${fitId(jobId)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "fit" ? entityToFit(entity) : undefined;
}

/** Every `kind: fit` file. */
export function readFits(dir: string = fitsDir()): Fit[] {
  return entityFiles(dir)
    .filter(({ entity }) => entity.kind === "fit")
    .map(({ entity }) => entityToFit(entity));
}

/** Replaces the job's fit with this check's. */
export function writeFit(fit: Fit, dir: string = fitsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${fit.id}.md`);
  writeFileSync(path, serializeEntity(fitToEntity(fit), { fieldOrder: FIT_ORDER }));
  return path;
}

/** The Claims a job CV may use: every Claim a strong or partial line cites, first-cited first. */
export function fitClaims(fit: Fit): string[] {
  return [...new Set(fit.lines.filter((l) => l.verdict !== "gap").flatMap((l) => l.claims))];
}
