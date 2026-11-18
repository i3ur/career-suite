import { join } from "node:path";
import { acceptProposal, declineProposal, findProposals, resolveDataRoot, type LearnProposal } from "@career/core";
import { GapError } from "@career/gap-checker";
import type { DraftDeps } from "./draft.ts";
import type { SentDeps } from "./lifecycle.ts";
import type { LearnResponse } from "./view.ts";

/**
 * Learn from sent CVs (roadmap 1.9): the wordings you improved by hand on two
 * or more sent CVs, proposed as those Claims' new first wording. Replaces
 * Career Tracker's `cv_pipeline.py learn`; see `@career/core` learn.ts.
 */

export type LearnDeps = DraftDeps & SentDeps;

function applicationsDir(deps: LearnDeps): string {
  return deps.applicationsDir?.() ?? join(resolveDataRoot(), "applications");
}

function proposals(deps: LearnDeps): LearnProposal[] {
  return findProposals({ bank: deps.readBank(), applicationsDir: applicationsDir(deps), cvsDir: deps.cvsDir() });
}

export function listLearn(deps: LearnDeps): LearnResponse {
  return { proposals: proposals(deps) };
}

/** Accepts or declines one open proposal; returns the proposals left and what changed. */
export function decideLearn(id: string, decision: "accept" | "decline", deps: LearnDeps): LearnResponse {
  const p = proposals(deps).find((x) => x.id === id);
  if (!p) throw new GapError(`No open proposal ${id}.`, 404);
  const today = deps.today();
  let done: string;
  if (decision === "decline") {
    declineProposal(p, applicationsDir(deps), today);
    done = `Declined ${id}: it won't be proposed again.`;
  } else {
    const r = acceptProposal(p, deps.readBank(), today);
    done = r.approved
      ? `${p.claim} now starts with your wording (note ${r.note}).`
      : `${p.claim} now starts with your wording (note ${r.note}). Its wordings weren't approved before, so approve them with the bank-wording skill or npm run bank -- approve ${p.claim}.`;
  }
  return { proposals: proposals(deps), done };
}
