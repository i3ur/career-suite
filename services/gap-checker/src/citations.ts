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

const PROSE = ["body", "knowledge", "limitations", "description"];

const COMMON = ["with", "have", "from", "this", "that", "your", "will", "would", "about"];
const keywords = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !COMMON.includes(w));

/** The sentences that share a word with the requirement, "…" for the rest; the whole text when none does. */
function relevantPart(text: string, requirement: string): string {
  const wanted = new Set(keywords(requirement));
  const sentences = text.split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  const kept = sentences.map((s) => (keywords(s).some((w) => wanted.has(w)) ? s : "…"));
  if (kept.every((s) => s === "…")) return text;
  return kept.filter((s, i) => s !== "…" || kept[i - 1] !== "…").join(" ");
}

/** Why a v3 line is a gap, in code's words and the bank's: never the model's. */
function gapReason(facts: NonNullable<GapBank["facts"]>, claimIds: string[], requirement: string): string {
  const quotes = facts.filter((f) => claimIds.includes(f.label)).map(({ external: { kind, field, value } }) => {
    const name = field.split(".").at(-1)!;
    const text = [value].flat().join(", ").replace(/^#+\s+(.+)$/gm, "$1:").replace(/\s+/g, " ").trim();
    // A perspective can mix unrelated topics. Other facts stay whole, so no limit on them is lost.
    if (kind === "perspective" && name === "body") return `"${relevantPart(text, requirement)}"`;
    return `"${PROSE.includes(name) ? text : `${name}: ${text}`}"`;
  });
  const reason = "The available evidence does not establish this requirement.";
  return quotes.length ? `${reason} The bank says: ${quotes.join(" ")}` : reason;
}

/** Drops bracketed evidence labels, "(E12)" or "(E1–E3, E7)": they mean nothing outside the model call. */
function withoutLabels(text: string): string {
  return text.replace(/\s*[([]E\d+(?:(?:\s*[,;–-]\s*|\s+and\s+)E\d+)*[)\]]/g, "");
}

export function checkCitations(report: Report, bank: GapBank): CheckedReport {
  const known = new Set(bank.facts?.map(f => f.label) ?? bank.claims.map((c) => c.id));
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
    // A project or role name in prose also needs its own field citation.
    // Only attach an exact, unique name on a confirmed context path.
    if (bank.facts && claimIds.length && r.verdict !== "gap") {
      const groups = new Set(bank.facts.filter(f => claimIds.includes(f.label)).flatMap(f =>
        [f.external.group, ...f.external.routes.filter(route => route.status === "resolved").flatMap(route => route.paths.flat())]));
      for (const f of bank.facts) {
        const { value, field, group } = f.external;
        if (!groups.has(group) || !["name", "employer", "title", "organisation", "customer"].includes(field) ||
            typeof value !== "string" || value.length < 3 || claimIds.includes(f.label)) continue;
        const words = (s: string) => " " + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
        if (!words(r.reasoning).includes(words(value)) ||
            bank.facts.some(other => other !== f && typeof other.external.value === "string" && words(other.external.value) === words(value))) continue;
        claimIds.push(f.label);
        citations++;
      }
    }
    let verdict = r.verdict;
    if (verdict !== "gap" && claimIds.length === 0) {
      issues.push({ requirement: r.requirement, problem: `verdict "${verdict}" had no valid claim; set to gap` });
      verdict = "gap";
    }
    // A lack of evidence cannot establish a personal limitation, so the model's
    // own prose for a gap is dropped. The cited facts are quoted instead.
    if (bank.facts && verdict === "gap") return { ...r, verdict, claimIds, reasoning: gapReason(bank.facts, claimIds, r.requirement) };
    return { ...r, verdict, claimIds, ...(bank.facts && { reasoning: withoutLabels(r.reasoning) }) };
  });

  return {
    report: { ...report, ...(bank.facts && { summary: withoutLabels(report.summary) }), requirements },
    issues,
    stats: { requirements: requirements.length, citations, inventedCitations: invented },
  };
}
