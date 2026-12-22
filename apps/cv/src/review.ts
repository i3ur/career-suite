import { codeCheck, cvReviewId, dataRootOf, readDraft, writeReview, type CvReview } from "@career/core";
import { GapError } from "@career/gap-checker";
import { draftCitations, draftSource, type DraftDeps } from "./draft.ts";
import { judgeDraft } from "./judge.ts";
import { loadCvModelSettings, type ModelOverride } from "./model-settings.ts";
import { reviewV3, type CallBody } from "./v3/models.ts";
import { bankV3 } from "./v3/store.ts";

/**
 * Reviews a job's saved CV draft (roadmap 1.5): the code check, then the
 * faithfulness judge, and saves the result as cvs/REVIEW-<job>.md. Every
 * finding blocks approval (roadmap 1.7), except a judge flag you accept.
 */
export type ReviewDeps = DraftDeps & {
  /** The faithfulness judge; tests pass a fake. */
  judge?: typeof judgeDraft;
};

export async function reviewSavedDraft(target: string, body: CallBody, deps: ReviewDeps): Promise<CvReview> {
  const selected = bankV3(deps);
  if (selected) return reviewV3(target, body, selected, deps);
  const draft = readDraft(target, deps.cvsDir());
  if (!draft) throw new GapError("This CV has no draft yet.", 404);
  const source = draftSource(target, deps);
  const { model, effort } = loadCvModelSettings(dataRootOf(deps.cvsDir())).resolve("cv.review", body);
  const bank = deps.readBank();
  const code = codeCheck(draft, bank, draftCitations("review", source, bank, draft).allowed);
  const judged = await (deps.judge ?? judgeDraft)(draft, bank, model, effort);
  const review: CvReview = {
    id: cvReviewId(target),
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
  if (readDraft(target, deps.cvsDir())?.revision !== draft.revision) throw new GapError("The draft changed while it was reviewed. Review again.", 409);
  writeReview(review, deps.cvsDir());
  return review;
}
