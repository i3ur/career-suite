// Client for the Gap Checker service (services/gap-checker in this repo).
// The service owns the logic: it reads the Evidence Bank, fetches postings,
// writes the report and checks its citations. This app is its page.
// Types mirror the service's responses; keep them in step with
// services/gap-checker/src (report.ts, citations.ts, service.ts).

export type Requirement = {
  requirement: string;
  kind: "must" | "nice";
  verdict: "strong" | "partial" | "gap";
  reasoning: string;
  claimIds: string[];
};

/** Shown, never rated. "stack": a job checked before the role's and the company's stack were kept apart. */
export type ContextItem = { item: string; kind: "duty" | "role-stack" | "company-stack" | "interview" | "stack" };

export type Report = {
  postingFound: boolean;
  summary: string;
  /** The posting itself states fewer than 3 requirements. */
  fewRequirements: boolean;
  requirements: Requirement[];
  context: ContextItem[];
};

export type CheckedReport = {
  report: Report;
  issues: { requirement: string; problem: string }[];
  stats: { requirements: number; citations: number; inventedCitations: number };
  retried?: boolean;
  mode?: "local" | "remote";
  model?: string;
  usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number };
};

export type FetchedPosting = {
  url: string;
  title?: string;
  text: string;
  source: "json-ld" | "page-text" | "file";
};

export type GapResponse = CheckedReport & { citations: Record<string, { id: string; path?: string }>; evidence: Record<string, string>; fetched?: FetchedPosting };

export type ServiceBank = {
  facts: { label: string }[];
  /** The bank exactly as the report model reads it. */
  rendered: string;
};

export const DEFAULT_SERVICE_URL = "http://127.0.0.1:4310";

export function serviceUrl(): string {
  return (process.env.GAP_SERVICE_URL ?? DEFAULT_SERVICE_URL).replace(/\/$/, "");
}

// No parameter properties: the eval runs this file with Node's type stripping.
export class ServiceError extends Error {
  readonly status: number;
  readonly body?: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${serviceUrl()}${path}`;
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ServiceError(
      `The Gap Checker service is not running at ${serviceUrl()}. Start it from the career-suite folder with: npm run gap`,
      503,
    );
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ServiceError(body.error ?? `Service request failed (${res.status})`, res.status, body);
  return body as T;
}

/** One gap check. `posting` is the text, a URL or a local file path; the service tells them apart. */
export function requestReport(posting: string, model?: string, generation?: string): Promise<GapResponse> {
  return call("/report", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(generation && { "x-bank-generation": generation }) },
    body: JSON.stringify({ posting, model }),
  });
}

export function requestBank(): Promise<ServiceBank> {
  return call("/bank");
}
