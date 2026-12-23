import { jobFit, type Fit, type Gap, type Job, type v3 } from "@career/core";
import type { GapBank } from "@career/gap-checker";
import type { CitedClaim, FitView, JobSummary, JobView } from "./view.ts";

/**
 * The fit view of a saved job: its requirement list, each line of its latest
 * check with the text of the facts it cites, and the gap files the check wrote.
 * It shows the check as Gap Checker returned it and adds nothing to it.
 */

export function fitView(job: Job, fit: Fit, gaps: Gap[], bank: GapBank): FitView {
  const { rows: lines, ...rest } = jobFit(job, fit, gaps);
  const cited = ({ id, path }: v3.Citation): CitedClaim => {
    const key = [id, path].filter(Boolean).join(".");
    // A stale fit may cite a record or field that is gone, and `cite` throws for those.
    try {
      const fact = bank.snapshot?.().knowledge.cite({ id, path: path ?? "body" });
      if (fact) return { id: key, text: String(fact.value) };
    } catch { /* shown as missing */ }
    return { id: key, missing: true };
  };
  const rows = lines.map(({ citations, ...row }) => ({ ...row, claims: citations.map(cited) }));
  const evidence = rows.filter(r => r.verdict !== "gap").flatMap(r => r.claims.filter(c => !c.missing));
  return { ...rest, rows, cvClaims: [...new Map(evidence.map(c => [c.id, c])).values()] };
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
