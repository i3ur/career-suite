import type { CheckedReport, Report } from "../src/gap-service.ts";
import type { Faithfulness, Label, Recall } from "./judges.ts";

// Pure scoring and table formatting; run.ts does the I/O.

// Faithfulness issue types the judge may report.
export const ISSUE_TYPES = ["added_fact", "uncited_fact", "stronger_verb", "dropped_hedge", "current_role", "verdict_too_strong"] as const;

export type Row = {
  posting: string;
  group: string;
  error?: string;
  /** Judgments that are missing: a failed call or an incomplete answer. */
  unjudged: number;
  requirements: number;
  citations: number;
  invented: number;
  downgraded: number;
  retried: number;
  lines: number;
  faithful: number;
  /** True statements whose record is cited or linked, but not that field. They don't make a line unfaithful. */
  linked: number;
  issues: Record<string, number>;
  /** Labelled requirements (must and nice), and those found as a rated line. */
  labels: number;
  found: number;
  mustLabels: number;
  mustFound: number;
  /** Labelled duties, those found anywhere, and those rated as a requirement. */
  duties: number;
  dutiesFound: number;
  dutiesRated: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
};

type Field = { group: string; links: Set<string> };

/** Each E label's record, and the records it points to. Reads the bank as the models read it. */
export function bankFields(rendered: string): Map<string, Field> {
  const fields = new Map<string, Field>();
  for (const line of rendered.split("\n")) {
    const match = /^\[(E\d+)\] (\{.*\})$/.exec(line);
    if (!match) continue;
    const { group, links, routes } = JSON.parse(match[2]!) as { group: string; links: [string, string][]; routes: { paths: string[][] }[] };
    fields.set(match[1]!, { group, links: new Set([...links.map(([, to]) => to), ...routes.flatMap((r) => r.paths.flat())]) });
  }
  return fields;
}

/**
 * True when every backing field is in a record the line cites, or in one a
 * cited record points to. Only forward: two Claims that share a Role are not
 * linked, or a line could cite one Claim and tell the other.
 */
export function isLinked(cited: string[], backing: string[], fields: Map<string, Field>): boolean {
  const reach = new Set(cited.flatMap((id) => {
    const field = fields.get(id);
    return field ? [field.group, ...field.links] : [];
  }));
  return backing.length > 0 && backing.every((id) => reach.has(fields.get(id)?.group ?? ""));
}

/** The judge's lines, with linked facts taken out of the issues and counted apart. */
export function settleLinks(faithfulness: Faithfulness, report: Report, fields: Map<string, Field>) {
  return faithfulness.lines.map((line) => {
    const cited = report.requirements[line.index]?.claimIds ?? [];
    const issues = line.issues.filter((i) => i.type !== "uncited_fact" || !isLinked(cited, i.backing, fields));
    return { index: line.index, issues, linked: line.issues.length - issues.length };
  });
}

export function scoreRow(input: {
  posting: string;
  group: string;
  error?: string;
  checked?: CheckedReport;
  ms?: number;
  faithfulness?: Faithfulness;
  /** The bank as the judge read it, to follow links. */
  bank?: string;
  labels?: Label[];
  recall?: Recall;
  unjudged?: number;
}): Row {
  const { checked, faithfulness, recall } = input;
  const lines = checked && faithfulness ? settleLinks(faithfulness, checked.report, bankFields(input.bank ?? "")) : [];
  const issues: Record<string, number> = {};
  for (const line of lines) for (const i of line.issues) issues[i.type] = (issues[i.type] ?? 0) + 1;
  // Matched indexes past the rated lines are context lines (judges.ts recallPrompt).
  const rated = checked?.report.requirements.length ?? 0;
  const matched = new Map(recall?.labels.map((l) => [l.index, l.matched]));
  const labels = (recall ? (input.labels ?? []) : []).map((l, i) => ({ kind: l.kind, matched: matched.get(i) ?? [] }));
  const requirements = labels.filter((l) => l.kind !== "duty");
  const musts = labels.filter((l) => l.kind === "must");
  const duties = labels.filter((l) => l.kind === "duty");
  // A requirement found only as context is a miss: the report did not rate it.
  const isFound = (l: { matched: number[] }) => l.matched.some((m) => m < rated);
  // A rated line that also covers a real requirement is not a duty by mistake.
  const asked = new Set(requirements.flatMap((l) => l.matched));
  const isRatedDuty = (l: { matched: number[] }) => l.matched.some((m) => m < rated && !asked.has(m));
  return {
    posting: input.posting,
    group: input.group,
    error: input.error,
    unjudged: input.unjudged ?? 0,
    requirements: checked?.stats.requirements ?? 0,
    citations: checked?.stats.citations ?? 0,
    invented: checked?.stats.inventedCitations ?? 0,
    downgraded: checked?.issues.filter((i) => i.problem.includes("set to gap")).length ?? 0,
    retried: checked?.retried ? 1 : 0,
    lines: lines.length,
    faithful: lines.filter((l) => l.issues.length === 0).length,
    linked: lines.reduce((n, l) => n + l.linked, 0),
    issues,
    labels: requirements.length,
    found: requirements.filter(isFound).length,
    mustLabels: musts.length,
    mustFound: musts.filter(isFound).length,
    duties: duties.length,
    dutiesFound: duties.filter((l) => l.matched.length > 0).length,
    dutiesRated: duties.filter(isRatedDuty).length,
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
    unjudged: sum("unjudged"),
    requirements: sum("requirements"),
    citations: sum("citations"),
    invented: sum("invented"),
    downgraded: sum("downgraded"),
    retried: sum("retried"),
    lines: sum("lines"),
    faithful: sum("faithful"),
    linked: sum("linked"),
    issues,
    labels: sum("labels"),
    found: sum("found"),
    mustLabels: sum("mustLabels"),
    mustFound: sum("mustFound"),
    duties: sum("duties"),
    dutiesFound: sum("dutiesFound"),
    dutiesRated: sum("dutiesRated"),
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
  const header = ["posting", "reqs", "invented", "→gap", "retry", "faithful", "linked", "issues", "recall", "must recall", "duties", "duty rated", "unjudged", "time s", "in tok", "out tok"];
  const body = all.map((r) => {
    const isTotal = r.posting === "TOTAL";
    const n = isTotal ? rows.filter((x) => !x.error).length || 1 : 1;
    // The total row shows the average time per report, not the sum.
    const time = isTotal ? `avg ${(r.ms / n / 1000).toFixed(0)}` : (r.ms / 1000).toFixed(0);
    if (r.error && !isTotal) return [r.posting, `error: ${r.error.slice(0, 60)}`, ...header.slice(2).map(() => "")];
    return [
      r.posting,
      String(r.requirements),
      `${r.invented}/${r.citations}`,
      String(r.downgraded),
      String(r.retried),
      r.lines ? `${r.faithful}/${r.lines} (${pct(r.faithful, r.lines)})` : "–",
      r.lines ? String(r.linked) : "–",
      issueCell(r.issues),
      r.labels ? `${r.found}/${r.labels} (${pct(r.found, r.labels)})` : "–",
      r.mustLabels ? `${r.mustFound}/${r.mustLabels} (${pct(r.mustFound, r.mustLabels)})` : "–",
      r.duties ? `${r.dutiesFound}/${r.duties}` : "–",
      r.duties ? String(r.dutiesRated) : "–",
      String(r.unjudged),
      time,
      String(r.inputTokens),
      String(r.outputTokens),
    ];
  });
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((b) => (b[i] ?? "").length)));
  const fmt = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;
  return [fmt(header), fmt(widths.map((w) => "-".repeat(w))), ...body.map(fmt)].join("\n");
}
