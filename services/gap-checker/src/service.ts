import { v3 } from "@career/core";
import { digest, evaluationBank, reviewFor, evidenceText, loadGapBank, type GapBank } from "./bank.ts";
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
export type GapRequest = { saved?: boolean; selection?: v3.Selection; posting?: unknown; model?: unknown; requirements?: FixedRequirement[] };

/** The answer: the checked report, the text of each cited Claim, and what was read when the input was a URL or a file. */
export type GapResponse = CheckedReport & { input?: { evidence: string; restricted: v3.Citation[] }; citations?: Record<string, v3.Citation>; evidence: Record<string, string>; fetched?: FetchedPosting };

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

export async function reviewGap(request: GapRequest, deps: GapDeps = defaultDeps) {
  const { posting } = await resolvePosting(request.posting, deps);
  const bank = (await deps.loadBank()).snapshot?.();
  if (!bank) return { choices: [], token: "" };
  const model = String(request.model ?? defaultModel());
  const { choices } = reviewFor(bank, posting, model);
  return v3.permissionReview(choices, [bank.dir, posting, request.requirements, model, bank.entities]);
}

export async function checkGaps(request: GapRequest, deps: GapDeps = defaultDeps): Promise<GapResponse> {
  const { model } = request;
  if (model !== undefined && !isModelId(model)) throw new GapError(`Unknown model "${String(model)}".`, 400);
  const { posting, fetched } = await resolvePosting(request.posting, deps);

  let bank: GapBank;
  let checked: CheckedReport;
  try {
    bank = await deps.loadBank();
    const selected = model ?? defaultModel();
    let extracted: CheckedReport["report"] | undefined;
    let fixed = request.requirements;
    if (request.selection) {
      const current = bank.snapshot?.();
      if (!current) throw new GapError("Bank changed. Review again.", 409);
      const choices = reviewFor(current, posting, selected).choices;
      const allowed = v3.consume(choices, [current.dir, posting, request.requirements, selected, current.entities], request.selection);
      // Keep reusable posting text free of restricted model output.
      if (allowed.length && request.saved && !fixed?.length) {
        extracted = (await deps.generate(bank, posting, selected)).report;
        if (!extracted.postingFound || !extracted.requirements.length) throw new GapError("No requirements found for a restricted check.", 422);
        const fresh = (await deps.loadBank()).snapshot?.();
        if (!fresh || fresh.dir !== current.dir || digest(fresh.entities) !== digest(current.entities))
          throw new GapError("Evidence changed. Review permissions again.", 409);
        fixed = extracted.requirements.map((r, i) => ({ id: "R" + (i + 1), requirement: r.requirement, kind: r.kind }));
      }
      bank = evaluationBank(current, posting, selected, allowed);
    }
    checked = await deps.generate(bank, posting, selected, fixed);
    if (extracted) {
      if (checked.report.requirements.length !== extracted.requirements.length) throw new GapError("Requirement list changed.", 409);
      checked.report.context = extracted.context;
      checked.report.requirements = checked.report.requirements.map((r, i) => ({
        ...r, requirement: extracted!.requirements[i]!.requirement, kind: extracted!.requirements[i]!.kind,
      }));
    }
  } catch (e) {
    if (e instanceof GapError) throw e;
    if (request.selection) throw new GapError("Restricted check failed or expired. Review again.", 409);
    throw new GapError(e instanceof Error ? e.message : "Report failed.", 500);
  }

  if (!checked.report.postingFound) {
    if (request.selection) throw new GapError("No posting found for the restricted check.", 422);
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
    return { ...checked, evidence, fetched, citations, input: {
      evidence: digest(bank.facts), restricted: bank.facts.filter(f => f.restricted).map(f => f.citation),
    } };
  }
  return { ...checked, evidence, fetched };
}
