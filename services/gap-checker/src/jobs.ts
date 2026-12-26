import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { digest, loadGapBank, type GapBank } from "./bank.ts";
import { requirementDigest, fitId, fitsDir, gapsDir, jobFit, jobsDir, readFit, readGaps, readJob, readJobs, saveJob, writeFit, writeJob, writeJobGaps, type Fit, type Gap, type GapWrite, type Job, type JobFitRow, type JobRequirement } from "@career/core";
import { fromJobContext, readContext, toJobContext, type ContextRead } from "./context.ts";
import { isModelId, type ModelId } from "./models.ts";
import { defaultModel } from "./report.ts";
import { checkGaps, defaultDeps, GapError, resolvePosting, type GapDeps, type GapResponse } from "./service.ts";

/**
 * Saved jobs and the gap list (roadmap 1.2). A job is saved once into the data
 * folder's jobs/; each check of a saved job writes the requirements it found
 * missing or partial into gaps/, where Self Education's gap list reads them,
 * and its whole fit matrix into fits/, where the CV app reads it (roadmap 1.3).
 */

export type JobDeps = GapDeps & {
  jobsDir: () => string;
  gapsDir: () => string;
  fitsDir: () => string;
  currentBank?: () => GapBank;
  readContext: (posting: string, model: ModelId) => Promise<ContextRead>;
  /** Today as YYYY-MM-DD. */
  today: () => string;
};

export const defaultJobDeps: JobDeps = {
  ...defaultDeps,
  jobsDir: () => jobsDir(),
  currentBank: () => loadGapBank(),
  gapsDir: () => gapsDir(),
  fitsDir: () => fitsDir(),
  readContext,
  today: () => new Date().toLocaleDateString("en-CA"),
};

export function currentFit(id: string, deps: Pick<JobDeps, "fitsDir" | "currentBank">, bank?: GapBank) {
  const fit = readFit(id, deps.fitsDir());
  if (fit) {
    // A fit saved with permission choices has another digest, so it shows as stale and is checked again.
    const facts = (bank ?? deps.currentBank?.())?.facts;
    fit.staleEvidence = !facts || digest(facts) !== fit.input.evidence;
  }
  return fit;
}

export type SaveJobRequest = { posting?: unknown; title?: unknown; company?: unknown; url?: unknown };

function optionalText(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new GapError(`${name} must be text.`, 400);
  return value.trim() || undefined;
}

/** A title when none is given: the fetched page's, else the posting's first line. */
export function guessTitle(posting: string, fetchedTitle?: string): string {
  const first = posting.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "Job";
  return (fetchedTitle?.trim() || first).slice(0, 120);
}

export async function saveJobPosting(
  request: SaveJobRequest,
  deps: JobDeps = defaultJobDeps,
): Promise<{ job: Job; created: boolean }> {
  const title = optionalText(request.title, "title");
  const company = optionalText(request.company, "company");
  const given = optionalText(request.url, "url");
  if (given && !/^https?:\/\/\S+$/.test(given)) throw new GapError("url must be an http(s) link.", 400);
  const { posting, fetched } = await resolvePosting(request.posting, deps);
  // A posting read from a file (a JD file) keeps the link it came from when one is given.
  const url = given ?? (fetched && fetched.source !== "file" ? fetched.url : undefined);
  return saveJob(
    { title: title ?? guessTitle(posting, fetched?.title), company, url, posting, saved: deps.today() },
    deps.jobsDir(),
  );
}

function fixedList(job: Job) {
  return job.requirements?.map(r => ({ id: r.id, requirement: r.requirement, kind: r.need }));
}

export type JobCheckResponse = GapResponse & { job: Job; gaps: GapWrite; fit: Fit };

/** Runs Gap Checker on a saved job and writes what it found into gaps/. */
export async function checkSavedJob(
  request: { job?: unknown; model?: unknown },
  deps: JobDeps = defaultJobDeps,
): Promise<JobCheckResponse> {
  if (typeof request.job !== "string" || !/^JOB-[A-Z0-9-]+$/.test(request.job)) {
    throw new GapError("Give a saved job id (JOB-...).", 400);
  }
  if (request.model !== undefined && !isModelId(request.model)) throw new GapError(`Unknown model "${String(request.model)}".`, 400);
  const job = readJob(request.job, deps.jobsDir());
  if (!job) throw new GapError(`No saved job ${request.job}.`, 404);

  // The saved text, never the URL again: the check runs on what was saved.
  // After the first check, the model rates the job's saved requirement list
  // instead of reading requirements again, so R3 stays R3 and its gap keeps its id.
  const fixed = fixedList(job);
  const paths = [deps.jobsDir(), deps.gapsDir(), deps.fitsDir()] as const;
  const result = await checkGaps(
    { posting: job.posting, model: request.model, requirements: fixed },
    { ...deps, fetchUrl: rejectFetch, readFile: rejectFetch },
  );
  const latest = deps.currentBank?.().facts;
  if (digest(paths) !== digest([deps.jobsDir(), deps.gapsDir(), deps.fitsDir()]) ||
      digest(job) !== digest(readJob(job.id, deps.jobsDir())) ||
      (latest && digest(latest) !== result.input.evidence)) {
    throw new GapError("Job or bank changed during evaluation. Check again.", 409);
  }
  if (!job.requirements?.length) {
    job.requirements = result.report.requirements.map((r, i) => ({ id: `R${i + 1}`, requirement: r.requirement, need: r.kind }));
    Object.assign(job, toJobContext(result.report.context));
    writeJob(job, paths[0]);
  } else {
    // A fixed check rates the saved list only; its context is the one saved with that list.
    result.report.context = fromJobContext(job);
  }
  // Lines come back in list order, one per requirement: line i is R(i+1).
  const refs = job.requirements.map((r) => r.id);
  const lines = result.report.requirements.map((r, i) => ({ ...r, ref: refs[i]! }));
  const citations = (line: typeof lines[number]) => line.claimIds.map(id => result.citations[id]!);
  const found = lines
    .filter((r) => r.verdict !== "strong")
    .map((r) => ({
      ref: r.ref,
      requirement: r.requirement,
      need: r.kind,
      verdict: r.verdict as "gap" | "partial",
      reasoning: r.reasoning,
      citations: citations(r),
    }));
  const gaps = writeJobGaps(job.id, found, deps.today(), paths[1]);
  const fit: Fit = {
    id: fitId(job.id),
    job: job.id,
    checked: deps.today(),
    model: result.model,
    summary: result.report.summary,
    input: { ...result.input, requirements: requirementDigest(job) },
    lines: lines.map((r) => ({ ref: r.ref, verdict: r.verdict, citations: citations(r), reasoning: r.reasoning })),
  };
  writeFit(fit, paths[2]);
  return { ...result, job, gaps, fit };
}

/**
 * Reads a saved job's duties, stacks and interview steps again, for a job
 * checked before the check kept them all. The requirement list, the fit and the
 * gaps stay as they are.
 */
export async function refreshContext(
  request: { job?: unknown; model?: unknown },
  deps: Pick<JobDeps, "jobsDir" | "readContext"> = defaultJobDeps,
): Promise<Job> {
  if (request.model !== undefined && !isModelId(request.model)) throw new GapError(`Unknown model "${String(request.model)}".`, 400);
  const job = savedJob(request.job, deps);
  if (!job.requirements?.length) throw new GapError(`${job.id} has no requirement list yet. Run the first check: it reads the context too.`, 409);
  const read = await deps.readContext(job.posting, request.model ?? defaultModel());
  if (!read.postingFound) throw new GapError(`The saved text of ${job.id} does not read as a job posting. Nothing changed.`, 422);
  if (digest(job) !== digest(savedJob(job.id, deps))) throw new GapError("Job changed during the read. Try again.", 409);
  Object.assign(job, toJobContext(read.context));
  writeJob(job, deps.jobsDir());
  return job;
}

async function rejectFetch(): Promise<never> {
  throw new GapError("A saved job is checked from its saved text.", 400);
}

export function listJobs(deps: Pick<JobDeps, "jobsDir"> = defaultJobDeps): Omit<Job, "posting">[] {
  return readJobs(deps.jobsDir()).map(({ posting: _posting, ...job }) => job);
}

export function listGaps(deps: Pick<JobDeps, "gapsDir"> = defaultJobDeps): Gap[] {
  return readGaps(deps.gapsDir());
}

function savedJob(id: unknown, deps: Pick<JobDeps, "jobsDir">): Job {
  if (typeof id !== "string" || !/^JOB-[A-Z0-9-]+$/.test(id)) throw new GapError("Give a saved job id (JOB-...).", 400);
  const job = readJob(id, deps.jobsDir());
  if (!job) throw new GapError(`No saved job ${id}.`, 404);
  return job;
}

/** One requirement with its latest verdict, as `jobs show` prints it. */
export type JobFitLine = JobFitRow;

export type JobShow = {
  job: Omit<Job, "posting">;
  /** The latest check, if the job has one. */
  fit?: {
    checked: string;
    model?: string;
    summary: string;
    /** True when the requirement list changed after this check: check again. */
    stale: boolean;
    lines: JobFitLine[];
  };
};

/** A saved job, its requirement list and its latest fit, without a model call. */
export function showJob(id: unknown, deps: Pick<JobDeps, "jobsDir" | "fitsDir" | "gapsDir"> = defaultJobDeps): JobShow {
  const { posting: _posting, ...job } = savedJob(id, deps);
  const fit = currentFit(job.id, deps);
  if (!fit) return { job };
  const { rows, counts: _counts, ...rest } = jobFit(job, fit, readGaps(deps.gapsDir()));
  return { job, fit: { ...rest, lines: rows } };
}

export type RequirementInput = { id?: unknown; requirement?: unknown; need?: unknown };

/**
 * Replaces a saved job's requirement list with the user's fixed one. A line
 * that keeps its id keeps its gap file; a new line (no id) gets the next free
 * R<n>; a line left out loses its open gap at the next check. The latest fit
 * no longer matches until the job is checked again.
 */
export function setRequirements(id: unknown, input: unknown, deps: Pick<JobDeps, "jobsDir"> = defaultJobDeps): Job {
  const job = savedJob(id, deps);
  if (!Array.isArray(input) || input.length === 0) throw new GapError("Give the requirement list as a JSON array of {id?, requirement, need?}.", 400);
  const items = input as RequirementInput[];
  const used = new Set<string>();
  for (const item of items) {
    if (item.id === undefined) continue;
    if (typeof item.id !== "string" || !/^R[1-9]\d*$/.test(item.id)) throw new GapError(`Requirement id must be R1, R2 ... got ${JSON.stringify(item.id)}.`, 400);
    if (used.has(item.id)) throw new GapError(`Requirement id ${item.id} appears twice.`, 400);
    used.add(item.id);
  }
  const taken = [...used, ...(job.requirements ?? []).map((r) => r.id)].map((r) => Number(r.slice(1)));
  let next = Math.max(0, ...taken) + 1;
  job.requirements = items.map((item): JobRequirement => {
    if (typeof item.requirement !== "string" || !item.requirement.trim()) throw new GapError("Every requirement needs its text.", 400);
    if (item.need !== undefined && item.need !== "must" && item.need !== "nice") throw new GapError(`need must be "must" or "nice", got ${JSON.stringify(item.need)}.`, 400);
    return {
      id: typeof item.id === "string" ? item.id : `R${next++}`,
      requirement: item.requirement.trim(),
      need: item.need === "nice" ? "nice" : "must",
    };
  });
  writeJob(job, deps.jobsDir());
  return job;
}

/** Rewrites every job file in today's layout; returns the ids whose file changed. Content stays the same. */
export function formatJobs(deps: Pick<JobDeps, "jobsDir"> = defaultJobDeps): string[] {
  const dir = deps.jobsDir();
  if (!existsSync(dir)) return [];
  return readJobs(dir).flatMap((job) => {
    const path = join(dir, `${job.id}.md`);
    const before = readFileSync(path, "utf8");
    writeJob(job, dir);
    return readFileSync(path, "utf8") === before ? [] : [job.id];
  });
}
