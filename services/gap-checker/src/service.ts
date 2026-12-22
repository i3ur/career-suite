import type { v3 } from "@career/core";
import { digest, evidenceText, loadGapBank, type GapBank } from "./bank.ts";
import type { CheckedReport } from "./citations.ts";
import { isModelId, type ModelId } from "./models.ts";
import { asLocalPath, asUrl, fetchPosting, PostingError, readPostingFile, type FetchedPosting } from "./posting.ts";
import { defaultModel, generateReport, type FixedRequirement } from "./report.ts";

/**
 * One gap check, from the raw input a person pastes to the answer a page shows.
 * The HTTP server and tests call this; nothing here knows about HTTP beyond the
 * status a failure maps to.
 */

export const MAX_POSTING_CHARS = 30_000;

/** `requirements`: a saved job's fixed list (not taken from HTTP input; jobs.ts passes it). */
export type GapRequest = { posting?: unknown; model?: unknown; requirements?: FixedRequirement[] };

/** The answer: the checked report, the text of each cited Claim, and what was read when the input was a URL or a file. */
export type GapResponse = CheckedReport & { input?: { evidence: string }; citations?: Record<string, v3.Citation>; evidence: Record<string, string>; fetched?: FetchedPosting };

export class GapError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 422 | 500,
    readonly fetched?: FetchedPosting,
  ) {
    super(message);
  }
}

export type GapDeps = {
  loadBank: () => GapBank | Promise<GapBank>;
  generate: (bank: GapBank, posting: string, model: ModelId, fixed?: FixedRequirement[]) => Promise<CheckedReport>;
  fetchUrl: (url: URL) => Promise<FetchedPosting>;
  readFile: (path: string) => Promise<FetchedPosting>;
};

export const defaultDeps: GapDeps = {
  loadBank: () => loadGapBank(),
  generate: generateReport,
  fetchUrl: fetchPosting,
  readFile: readPostingFile,
};

/**
 * The posting text from what a person pasted: a bare URL is fetched, a local
 * file path is read, anything else is the posting text itself.
 */
export async function resolvePosting(
  input: unknown,
  deps: Pick<GapDeps, "fetchUrl" | "readFile">,
): Promise<{ posting: string; fetched?: FetchedPosting }> {
  if (typeof input !== "string") throw new GapError("Paste a job posting, its URL or a file path.", 400);
  let posting = input;
  let fetched: FetchedPosting | undefined;
  const url = asUrl(input);
  const path = url ? null : asLocalPath(input);
  if (url || path) {
    try {
      fetched = url ? await deps.fetchUrl(url) : await deps.readFile(path!);
      posting = fetched.text;
    } catch (e) {
      if (e instanceof PostingError) throw new GapError(e.message, 422);
      throw e;
    }
  }

  if (posting.trim().length < 50) throw new GapError("Paste the full job posting (at least 50 characters) or its URL.", 400);
  if (posting.length > MAX_POSTING_CHARS) throw new GapError(`Posting is too long (max ${MAX_POSTING_CHARS} characters).`, 400);
  return { posting, fetched };
}

export async function checkGaps(request: GapRequest, deps: GapDeps = defaultDeps): Promise<GapResponse> {
  const { model } = request;
  if (model !== undefined && !isModelId(model)) throw new GapError(`Unknown model "${String(model)}".`, 400);
  const { posting, fetched } = await resolvePosting(request.posting, deps);

  let bank: GapBank;
  let checked: CheckedReport;
  try {
    bank = await deps.loadBank();
    checked = await deps.generate(bank, posting, model ?? defaultModel(), request.requirements);
  } catch (e) {
    if (e instanceof GapError) throw e;
    throw new GapError(e instanceof Error ? e.message : "Report failed.", 500);
  }

  if (!checked.report.postingFound) {
    const where = fetched ? ` at ${fetched.url}` : "";
    throw new GapError(`No job posting found${where}. ${checked.report.summary} Paste the posting text instead.`, 422, fetched);
  }

  // The text of each cited Claim, so the page can show the evidence.
  const cited = new Set(checked.report.requirements.flatMap((r) => r.claimIds));
  const evidence: Record<string, string> = {};
  for (const claim of bank.claims) if (cited.has(claim.id)) evidence[claim.id] = evidenceText(claim);

  if (bank.facts) {
    const citations: Record<string, v3.Citation> = {};
    for (const f of bank.facts) if (cited.has(f.label)) {
      citations[f.label] = f.citation;
      evidence[f.label] = String(f.external.value);
    }
    return { ...checked, evidence, fetched, citations, input: { evidence: digest(bank.facts) } };
  }
  return { ...checked, evidence, fetched };
}
