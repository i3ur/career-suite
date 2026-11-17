import { allowedClaims, codeCheck, cvReviewId, readDraft, readFit, writeReview, type CvReview } from "@career/core";
import { GapError, isModelId, type ModelId } from "@career/gap-checker";
import type { DraftDeps } from "./draft.ts";
import { judgeDraft } from "./judge.ts";

/**
 * Reviews a job's saved CV draft (roadmap 1.5): the code check, then the
 * faithfulness judge, and saves the result as cvs/REVIEW-<job>.md. Every
 * finding blocks; approving (roadmap 1.7) will need a clean review of the
 * current revision.
 */
/**
 * The judge's model: REVIEW_MODEL, else Opus. On the verdicts eval (2026-11-17)
 * Opus agreed with all 45 judge cases in two of three runs and 44 in the third;
 * Sonnet missed a dropped "prototyping" hedge in most runs (43–45).
 */
export function reviewModel(): ModelId {
  const value = process.env.REVIEW_MODEL ?? "claude-opus-5-5";
  if (!isModelId(value)) throw new Error(`REVIEW_MODEL must be a known model id, got "${value}"`);
  return value;
}

export type ReviewDeps = DraftDeps & {
  /** The faithfulness judge; tests pass a fake. */
  judge?: typeof judgeDraft;
};

export async function reviewSavedDraft(jobId: string, body: { model?: unknown }, deps: ReviewDeps): Promise<CvReview> {
  const draft = readDraft(jobId, deps.cvsDir());
  if (!draft) throw new GapError("This job has no draft yet.", 404);
  const fit = readFit(jobId, deps.fitsDir());
  if (!fit) throw new GapError("This job has no fit check; a review checks the draft against it.", 409);
  if (body.model !== undefined && !isModelId(body.model)) throw new GapError(`Unknown model ${String(body.model)}.`, 400);
  const model: ModelId = (body.model as ModelId | undefined) ?? reviewModel();
  const bank = deps.readBank();
  const code = codeCheck(draft, bank, allowedClaims(bank, fit, draft.relocation));
  const judged = await (deps.judge ?? judgeDraft)(draft, bank, model);
  const review: CvReview = {
    id: cvReviewId(jobId),
    cv: draft.id,
    revision: draft.revision,
    checked: deps.today(),
    result: code.length || judged.findings.length ? "blocked" : "clean",
    code,
    judge: judged.findings,
    judged: judged.judged,
    ...(judged.model ? { model: judged.model } : {}),
  };
  // The draft may have been saved again while the judge read it: keep the review only if it still matches.
  if (readDraft(jobId, deps.cvsDir())?.revision !== draft.revision) throw new GapError("The draft changed while it was reviewed. Review again.", 409);
  writeReview(review, deps.cvsDir());
  return review;
}
