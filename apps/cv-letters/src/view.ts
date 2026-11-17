/**
 * What the CV app's page shows, built on the server from the data folder.
 * Shared by the server and the page, so no server-only imports here.
 */

export type Verdict = "strong" | "partial" | "gap";

export type CitedClaim = {
  id: string;
  /** Its first wording, else its statement, as Gap Checker shows it. */
  text?: string;
  /** Cited by the check but no longer a public_cv Claim in the bank. */
  missing?: boolean;
};

export type FitRow = {
  ref: string;
  requirement: string;
  need: "must" | "nice";
  /** Undefined when the latest check has no line for this requirement. */
  verdict?: Verdict;
  claims: CitedClaim[];
  reasoning: string;
  /** The gap file for a gap or partial line, and whether you closed it. */
  gap?: { id: string; status: "open" | "closed" };
};

export type FitCounts = Record<Verdict, number> & {
  /** Must-have requirements rated strong, of all must-haves. */
  mustStrong: number;
  musts: number;
};

export type FitView = {
  checked: string;
  model?: string;
  summary: string;
  counts: FitCounts;
  rows: FitRow[];
  /** The Claims a job CV may use (strong and partial lines), in first-cited order. */
  cvClaims: CitedClaim[];
};

export type JobSummary = {
  id: string;
  title: string;
  company?: string;
  url?: string;
  saved: string;
  requirements: number;
  fit?: { checked: string; counts: FitCounts };
};

export type JobView = {
  job: JobSummary & { posting: string };
  fit?: FitView;
};

export type JobsResponse = { jobs: JobSummary[]; models: readonly { id: string; label: string }[]; defaultModel: string };

export type ApiError = { error: string };
