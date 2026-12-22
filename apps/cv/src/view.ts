import type { v3, FitCounts, FitVerdict, CvDraft, CvExport, CvReview, CvVersion, DraftIssue, DraftLine, DraftProject, LearnProposal, ReviewFinding } from "@career/core";

/**
 * What the CV app's page shows, built on the server from the data folder.
 * Shared by the server and the page, so no server-only imports here.
 */

export type Verdict = FitVerdict;
export type { FitCounts };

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

export type FitView = {
  checked: string;
  model?: string;
  summary: string;
  /** True when the requirement list changed after this check: check again. */
  stale: boolean;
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
  fit?: { checked: string; stale: boolean; counts: FitCounts };
};

export type JobView = {
  limited?: boolean;
  v3?: true;
  job: JobSummary & { posting: string };
  fit?: FitView;
  /** The job's CV draft, if there is one. */
  draft?: { revision: number; edited: string; fit: string };
};

/** A Claim as the draft editor shows it. */
export type DraftClaim = {
  id: string;
  citation?: v3.Citation;
  /** Its first wording, else its statement: what a new line from it says. */
  text: string;
  wordings: string[];
  /** Its wordings carry a current approval stamp. */
  approved: boolean;
  /** The job's fit (or the fixed CV parts) allows it. */
  allowed: boolean;
  /** A Summary line may cite it whatever the fit picks (approved and CV-eligible). */
  summary?: true;
  /** Cited by the draft but no longer an eligible Claim in the bank. */
  missing?: boolean;
  /** The user added it to this draft on purpose (beyond the fit). */
  added?: true;
  /** Cited by the saved draft, but the latest fit no longer picks it: kept with a warning. */
  kept?: true;
};

export type DraftView = {
  v3?: true;
  reviewStale?: true;
  reviewDigest?: string;
  exportBlocked?: string;
  revisionToken?: string;
  availableWordings?: { id: string; text: string; claims: string[]; section: string; role?: string; project?: string }[];
  draft: CvDraft;
  issues: DraftIssue[];
  /** Every Claim the draft cites or may cite, by id. */
  claims: Record<string, DraftClaim>;
  /** The "Earlier roles" line the condensed Roles print as; left out when none are condensed. */
  earlier?: string;
  /** Allowed Claims no line cites yet. */
  unused: string[];
  /** Approved, CV-eligible bank Claims outside the allowed list: what the user may add to this draft. */
  addable: { id: string; text: string }[];
  /** Date of the job's latest fit check; newer than draft.fit means the fit changed. "" for a generic CV. */
  fitChecked: string;
  /** The job's title and company, or the generic setup's title. */
  title: string;
  /** The latest review (roadmap 1.5); out of date when its revision isn't the draft's. */
  review?: CvReview;
  /** The latest export (roadmap 1.6); out of date when its revision isn't the draft's. */
  export?: CvExport;
  /** Approved revisions (roadmap 1.7), newest first; sent ones keep their files. */
  versions: VersionSummary[];
};

/** An approved revision as the page lists it (its draft copy stays on the server). */
export type VersionSummary = Omit<CvVersion, "draft"> & { v3?: true; legacy?: true; exported?: boolean; damaged?: boolean };

/** A generic CV setup and its draft, if any (roadmap 1.7). */
export type SetupSummary = {
  id: string;
  title: string;
  headline: string;
  descriptor: string;
  default: boolean;
  claims: number;
  draft?: { revision: number; edited: string };
};

export type SetupsResponse = { setups: SetupSummary[]; v3?: true };

/** A CV template the renderer offers (tools/cv-render). */
export type CvTemplate = { id: string; name: string; description: string };

export type TemplatesResponse = { default: string; templates: CvTemplate[] };

/** What the page sends to save: the lines, and each Role's bullets by Role id. */
export type DraftEdit = Pick<CvDraft, "header" | "summary" | "skills" | "education" | "languages"> & {
  roles: Record<string, DraftLine[]>;
  /** Personal projects: name, dates, lines. Left out: kept as they are. */
  projects?: DraftProject[];
  /** The oldest Roles to print as one "Earlier roles" line, by Role id. Left out: kept as they are. */
  condensed?: string[];
  /** Left out: kept as they are. */
  headline?: string;
  descriptor?: string;
  headlineCitations?: string[];
  descriptorCitations?: string[];
};

export type JobsResponse = { limited?: boolean; v3?: true; jobs: JobSummary[]; models: readonly { id: string; label: string }[]; defaultModel: string };

export type ApiError = { error: string };

/** Learn from sent CVs (roadmap 1.9): open proposals, and what the last decision changed. */
export type LearnResponse = { v3?: true; proposals: LearnProposal[]; done?: string };
