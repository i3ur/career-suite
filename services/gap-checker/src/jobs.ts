import { gapsDir, jobsDir, readGaps, readJob, readJobs, saveJob, writeJobGaps, type Gap, type GapWrite, type Job } from "@career/core";
import { isModelId } from "./models.ts";
import { checkGaps, defaultDeps, GapError, resolvePosting, type GapDeps, type GapResponse } from "./service.ts";

/**
 * Saved jobs and the gap list (roadmap 1.2). A job is saved once into the data
 * folder's jobs/; each check of a saved job writes the requirements it found
 * missing or partial into gaps/, where later apps (Self Education's gap list,
 * the CV app's fit view) read them.
 */

export type JobDeps = GapDeps & {
  jobsDir: () => string;
  gapsDir: () => string;
  /** Today as YYYY-MM-DD. */
  today: () => string;
};

export const defaultJobDeps: JobDeps = {
  ...defaultDeps,
  jobsDir: () => jobsDir(),
  gapsDir: () => gapsDir(),
  today: () => new Date().toLocaleDateString("en-CA"),
};

export type SaveJobRequest = { posting?: unknown; title?: unknown; company?: unknown };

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
  const { posting, fetched } = await resolvePosting(request.posting, deps);
  const url = fetched && fetched.source !== "file" ? fetched.url : undefined;
  return saveJob(
    { title: title ?? guessTitle(posting, fetched?.title), company, url, posting, saved: deps.today() },
    deps.jobsDir(),
  );
}

export type JobCheckResponse = GapResponse & { job: Job; gaps: GapWrite };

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
  const result = await checkGaps({ posting: job.posting, model: request.model }, { ...deps, fetchUrl: rejectFetch, readFile: rejectFetch });
  const found = result.report.requirements
    .filter((r) => r.verdict !== "strong")
    .map((r) => ({
      requirement: r.requirement,
      need: r.kind,
      verdict: r.verdict as "gap" | "partial",
      reasoning: r.reasoning,
      claims: r.claimIds,
    }));
  const gaps = writeJobGaps(job.id, found, deps.today(), deps.gapsDir());
  return { ...result, job, gaps };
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
