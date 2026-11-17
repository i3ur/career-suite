import type { GapBank } from "./bank.ts";
import type { Report } from "./report.ts";

// Facts strict: a report line may only cite Claims that exist in the bank and
// are eligible. Anything else is an invented citation; it is removed, and a
// strong/partial verdict left with no Claim drops to gap.

export type CitationIssue = {
  requirement: string;
  problem: string;
};

export type CheckedReport = {
  report: Report;
  issues: CitationIssue[];
  stats: {
    requirements: number;
    citations: number;
    inventedCitations: number;
  };
  retried?: boolean;
  mode?: "local" | "remote";
  model?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
  };
};

export function checkCitations(report: Report, bank: GapBank): CheckedReport {
  const known = new Set(bank.claims.map((c) => c.id));
  const issues: CitationIssue[] = [];
  let citations = 0;
  let invented = 0;

  const requirements = report.requirements.map((r) => {
    const claimIds = r.claimIds.filter((id) => {
      citations++;
      if (known.has(id)) return true;
      invented++;
      issues.push({ requirement: r.requirement, problem: `cited unknown claim ${id}` });
      return false;
    });
    let verdict = r.verdict;
    if (verdict !== "gap" && claimIds.length === 0) {
      issues.push({ requirement: r.requirement, problem: `verdict "${verdict}" had no valid claim; set to gap` });
      verdict = "gap";
    }
    return { ...r, verdict, claimIds };
  });

  return {
    report: { ...report, requirements },
    issues,
    stats: { requirements: requirements.length, citations, inventedCitations: invented },
  };
}
