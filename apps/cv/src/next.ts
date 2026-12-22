import type { CvExport, CvReview } from "@career/core";
import type { DraftView } from "./view.ts";

/**
 * The next step of a CV, read from the same records the app's gates
 * check (review → approve → export → sent). For agents: it says what to do
 * next and why; the commands still enforce the gates.
 */
export type NextStep = {
  step: "review" | "fix" | "approve" | "export" | "sent" | "done";
  reason: string;
  /** Steps only the user may take: ask in chat first. */
  user?: true;
};

type Lifecycle = { revision: number; review?: CvReview; export?: CvExport; versions: { revision: number; sent?: string }[] };

function lifecycleNext({ revision, review, export: exported, versions }: Lifecycle): NextStep {
  if (!review) return { step: "review", reason: `Revision ${revision} has no review yet.` };
  if (review.revision !== revision) return { step: "review", reason: `The review is for revision ${review.revision}; the draft is revision ${revision}.` };
  const version = versions.find((v) => v.revision === revision);
  if (!version) {
    const n = review.code.length;
    if (n) return { step: "fix", reason: `The code check found ${n} ${n === 1 ? "problem" : "problems"} (${review.code.map((f) => f.at).join(", ")}): fix ${n === 1 ? "it" : "them"}, then review again.` };
    if (review.judge.length)
      return {
        step: "approve",
        user: true,
        reason: `The judge flagged ${review.judge.map((f) => f.at).join(", ")}: fix them and review again, or the user accepts each flag when approving.`,
      };
    return { step: "approve", user: true, reason: `Revision ${revision} has a clean review: the user may approve it.` };
  }
  if (version.sent) return { step: "done", reason: `Revision ${revision} was sent on ${version.sent}.` };
  if (!exported || exported.revision !== revision) return { step: "export", reason: `Revision ${revision} is approved but not exported.` };
  return { step: "sent", user: true, reason: `Revision ${revision} is exported: mark it sent once the user has sent it.` };
}

export function draftNext(view: DraftView): NextStep {
  if (view.v3) {
    const version = view.versions.find(v => v.revision === view.draft.revision);
    if (version?.sent) return { step: "done", reason: `Revision ${version.revision} was sent on ${version.sent}.` };
    if (version && view.export?.revision === version.revision)
      return { step: "sent", user: true, reason: `Revision ${version.revision} is exported: mark it sent once the user has sent it.` };
    if (version && view.exportBlocked) return { step: "fix", reason: view.exportBlocked };
    if (version) return { step: "export", reason: `Revision ${version.revision} is approved with its template and ready to export.` };
  }
  return lifecycleNext({ revision: view.draft.revision, review: view.review, export: view.export, versions: view.versions });
}
