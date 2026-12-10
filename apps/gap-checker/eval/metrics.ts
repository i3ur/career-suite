import type { CheckedReport } from "../src/gap-service.ts";
import type { Faithfulness, Label, Recall } from "./judges.ts";

// Pure scoring and table formatting; run.ts does the I/O.

// Faithfulness issue types the judge may report.
export const ISSUE_TYPES = ["added_fact", "uncited_fact", "stronger_verb", "dropped_hedge", "current_role", "verdict_too_strong"] as const;

export type Row = {
  posting: string;
  group: string;
  error?: string;
  requirements: number;
  citations: number;
  invented: number;
  downgraded: number;
  retried: number;
  lines: number;
  faithful: number;
  issues: Record<string, number>;
  labels: number;
  found: number;
  mustLabels: number;
  mustFound: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
};

export function scoreRow(input: {
  posting: string;
  group: string;
  error?: string;
  checked?: CheckedReport;
  ms?: number;
  faithfulness?: Faithfulness;
  labels?: Label[];
  recall?: Recall;
}): Row {
  const { checked, faithfulness, labels, recall } = input;
  const issues: Record<string, number> = {};
  for (const line of faithfulness?.lines ?? []) for (const i of line.issues) issues[i.type] = (issues[i.type] ?? 0) + 1;
  const found = new Set(recall?.labels.filter((l) => l.matched.length > 0).map((l) => l.index));
  const musts = (labels ?? []).map((l, i) => ({ ...l, i })).filter((l) => l.kind === "must");
  return {
    posting: input.posting,
    group: input.group,
    error: input.error,
    requirements: checked?.stats.requirements ?? 0,
    citations: checked?.stats.citations ?? 0,
    invented: checked?.stats.inventedCitations ?? 0,
    downgraded: checked?.issues.filter((i) => i.problem.includes("set to gap")).length ?? 0,
    retried: checked?.retried ? 1 : 0,
    lines: faithfulness?.lines.length ?? 0,
    faithful: faithfulness?.lines.filter((l) => l.verdict === "faithful").length ?? 0,
    issues,
    labels: recall ? (labels?.length ?? 0) : 0,
    found: recall ? found.size : 0,
    mustLabels: recall ? musts.length : 0,
    mustFound: recall ? musts.filter((l) => found.has(l.i)).length : 0,
    ms: input.ms ?? 0,
    inputTokens: checked?.usage?.inputTokens ?? 0,
    outputTokens: checked?.usage?.outputTokens ?? 0,
  };
}

export function totals(rows: Row[]): Row {
  const sum = (key: keyof Row) => rows.reduce((n, r) => n + (r[key] as number), 0);
  const issues: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.issues)) issues[k] = (issues[k] ?? 0) + v;
  return {
    posting: "TOTAL",
    group: "",
    error: rows.some((r) => r.error) ? `${rows.filter((r) => r.error).length} failed` : undefined,
    requirements: sum("requirements"),
    citations: sum("citations"),
    invented: sum("invented"),
    downgraded: sum("downgraded"),
    retried: sum("retried"),
    lines: sum("lines"),
    faithful: sum("faithful"),
    issues,
    labels: sum("labels"),
    found: sum("found"),
    mustLabels: sum("mustLabels"),
    mustFound: sum("mustFound"),
    ms: sum("ms"),
    inputTokens: sum("inputTokens"),
    outputTokens: sum("outputTokens"),
  };
}

const pct = (n: number, d: number) => (d === 0 ? "–" : `${Math.round((100 * n) / d)}%`);

// Short codes for the issue column, in ISSUE_TYPES order.
const ISSUE_CODES: Record<(typeof ISSUE_TYPES)[number], string> = {
  added_fact: "add",
  uncited_fact: "unc",
  stronger_verb: "verb",
  dropped_hedge: "hedge",
  current_role: "cur",
  verdict_too_strong: "vrd",
};

function issueCell(issues: Record<string, number>): string {
  return ISSUE_TYPES.filter((t) => issues[t]).map((t) => `${ISSUE_CODES[t]} ${issues[t]}`).join(", ") || "–";
}

export const ISSUE_LEGEND = ISSUE_TYPES.map((t) => `${ISSUE_CODES[t]} = ${t}`).join(", ");

// A Markdown table; it also reads fine in a terminal.
export function table(rows: Row[]): string {
  const all = [...rows, totals(rows)];
  const header = ["posting", "reqs", "invented", "→gap", "retry", "faithful", "issues", "recall", "must recall", "time s", "in tok", "out tok"];
  const body = all.map((r) => {
    const isTotal = r.posting === "TOTAL";
    const n = isTotal ? rows.filter((x) => !x.error).length || 1 : 1;
    // The total row shows the average time per report, not the sum.
    const time = isTotal ? `avg ${(r.ms / n / 1000).toFixed(0)}` : (r.ms / 1000).toFixed(0);
    if (r.error && !isTotal) return [r.posting, `error: ${r.error.slice(0, 60)}`, "", "", "", "", "", "", "", "", "", ""];
    return [
      r.posting,
      String(r.requirements),
      `${r.invented}/${r.citations}`,
      String(r.downgraded),
      String(r.retried),
      r.lines ? `${r.faithful}/${r.lines} (${pct(r.faithful, r.lines)})` : "–",
      issueCell(r.issues),
      r.labels ? `${r.found}/${r.labels} (${pct(r.found, r.labels)})` : "–",
      r.mustLabels ? `${r.mustFound}/${r.mustLabels} (${pct(r.mustFound, r.mustLabels)})` : "–",
      time,
      String(r.inputTokens),
      String(r.outputTokens),
    ];
  });
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((b) => (b[i] ?? "").length)));
  const fmt = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;
  return [fmt(header), fmt(widths.map((w) => "-".repeat(w))), ...body.map(fmt)].join("\n");
}
