import { fitClaims, jobFit, type Fit, type Gap, type Job } from "@career/core";
import { evidenceText, type GapBank } from "@career/gap-checker";
import type { CitedClaim, FitView, JobSummary, JobView } from "./view.ts";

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

export function fitView(job: Job, fit: Fit, gaps: Gap[], bank: GapBank): FitView {
  const claim = claimLookup(bank);
  const { rows, ...rest } = jobFit(job, fit, gaps);
  const result = {
    ...rest,
    rows: rows.map((r) => ({ ...r, claims: r.citations?.map(c => {
      const id = [c.id, c.path].filter(Boolean).join(".");
      // A stale fit may cite a record or field that is gone, and `cite` throws for those.
      try {
        const fact = bank.snapshot?.().knowledge.cite({ id: c.id, path: c.path ?? "body" });
        if (fact) return { id, text: String(fact.value) };
      } catch { /* shown as missing */ }
      return { id, missing: true };
    }) ?? r.claims.map(claim) })),
    cvClaims: fitClaims(fit).map(claim),
  };
  if (fit.input) result.cvClaims = [...new Map(result.rows.filter(r => r.verdict !== "gap")
    .flatMap(r => r.claims.filter(c => !c.missing).map(c => [c.id, c] as const))).values()];
  return result;
}

export function jobSummary(job: Job, fit: Fit | undefined): JobSummary {
  const { posting: _posting, requirements, ...rest } = job;
  return {
    ...rest,
    requirements: requirements?.length ?? 0,
    fit: fit && (({ checked, stale, counts }) => ({ checked, stale, counts }))(jobFit(job, fit, [])),
  };
}

export function jobView(job: Job, fit: Fit | undefined, gaps: Gap[], bank: GapBank): JobView {
  return {
    job: { ...jobSummary(job, fit), posting: job.posting },
    fit: fit && fitView(job, fit, gaps, bank),
  };
}
