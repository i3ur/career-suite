import { fitClaims, type Fit, type Gap, type Job } from "@career/core";
import { evidenceText, type GapBank } from "@career/gap-checker";
import type { CitedClaim, FitCounts, FitRow, FitView, JobSummary, JobView } from "./view.ts";

/**
 * The fit view of a saved job: its requirement list, each line of its latest
 * check with the text of the Claims it cites, and the gap files the check wrote.
 * It shows the check as Gap Checker returned it and adds nothing to it.
 */

function claimLookup(bank: GapBank): (id: string) => CitedClaim {
  const byId = new Map(bank.claims.map((c) => [c.id, c]));
  return (id) => {
    const claim = byId.get(id);
    return claim ? { id, text: evidenceText(claim) } : { id, missing: true };
  };
}

export function fitCounts(rows: Pick<FitRow, "verdict" | "need">[]): FitCounts {
  const counts: FitCounts = { strong: 0, partial: 0, gap: 0, mustStrong: 0, musts: 0 };
  for (const row of rows) {
    if (row.verdict) counts[row.verdict]++;
    if (row.need === "must") {
      counts.musts++;
      if (row.verdict === "strong") counts.mustStrong++;
    }
  }
  return counts;
}

export function fitView(job: Job, fit: Fit, gaps: Gap[], bank: GapBank): FitView {
  const claim = claimLookup(bank);
  const lines = new Map(fit.lines.map((l) => [l.ref, l]));
  const gapByRef = new Map(gaps.filter((g) => g.job === job.id).map((g) => [g.ref, g]));
  const requirements = job.requirements ?? fit.lines.map((l) => ({ id: l.ref, requirement: l.ref, need: "must" as const }));
  const rows: FitRow[] = requirements.map((r) => {
    const line = lines.get(r.id);
    const gap = line && line.verdict !== "strong" ? gapByRef.get(r.id) : undefined;
    return {
      ref: r.id,
      requirement: r.requirement,
      need: r.need,
      verdict: line?.verdict,
      claims: (line?.claims ?? []).map(claim),
      reasoning: line?.reasoning ?? "",
      gap: gap && { id: gap.id, status: gap.status },
    };
  });
  return {
    checked: fit.checked,
    model: fit.model,
    summary: fit.summary,
    counts: fitCounts(rows),
    rows,
    cvClaims: fitClaims(fit).map(claim),
  };
}

export function jobSummary(job: Job, fit: Fit | undefined): JobSummary {
  const { posting: _posting, requirements, ...rest } = job;
  const need = new Map((requirements ?? []).map((r) => [r.id, r.need]));
  return {
    ...rest,
    requirements: requirements?.length ?? 0,
    fit: fit && {
      checked: fit.checked,
      counts: fitCounts(fit.lines.map((l) => ({ verdict: l.verdict, need: need.get(l.ref) ?? "must" }))),
    },
  };
}

export function jobView(job: Job, fit: Fit | undefined, gaps: Gap[], bank: GapBank): JobView {
  return {
    job: { ...jobSummary(job, fit), posting: job.posting },
    fit: fit && fitView(job, fit, gaps, bank),
  };
}
