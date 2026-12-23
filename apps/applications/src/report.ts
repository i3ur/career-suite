/**
 * Read-only feedback report: response rate and furthest stage by
 * positioning, archetype, score band and role family. Only rows that were
 * sent (`applied`) count. It never changes the bank or the tracker, and the
 * sample is small: every number is a hint.
 *
 *   responded   furthest stage is anything beyond `no_response`
 *   unknown     missing or unrecognized stage, or conflicting no_response; not counted as `no_response`
 *   rate        responded / (responded + no_response), unknown left out
 *   progressed  furthest stage beyond `screen_reject`
 */
import { responseCategory } from "./classify.ts";
import { STAGES, type TrackerRow } from "./tracker.ts";

const UNKNOWN = "unknown";
const NO_POSITIONING = "(none recorded)";
/** First match wins; order matters ("engineering manager" before "engineer"). */
const ROLE_FAMILIES: [string, string[]][] = [
  ["management", ["engineering manager", "head of", "director", "vp ", "team lead", "tech lead", "lead"]],
  ["architecture", ["architect", "solution"]],
  ["staff+", ["staff", "principal"]],
  ["developer experience", ["developer experience", "devrel", "developer relations", "dx"]],
  ["ai", ["machine learning", " ml ", " ai ", "ai ", "llm"]],
  ["senior ic", ["senior", "sr."]],
];
const NO_SCORE = "no score";
const HINT = "Hints only: the sample is small (tens of applications); do not act on differences between groups.";
const PROGRESSED = new Set<string>(STAGES.slice(STAGES.indexOf("screen_reject") + 1));

type Counts = Map<string, number>;

export function roleFamily(role: string): string {
  const text = ` ${role.toLowerCase()} `;
  for (const [family, keywords] of ROLE_FAMILIES) if (keywords.some((keyword) => text.includes(keyword))) return family;
  return "other";
}

function scoreBand(value: unknown, bands: [number, string][], top: string): string {
  if (value === undefined || value === null || value === "") return NO_SCORE;
  for (const [limit, label] of bands) if (Number(value) < limit) return label;
  return top;
}

const fitBand = (row: TrackerRow) => scoreBand(row.fit_score, [[75, "fit under 75"], [85, "fit 75-84"]], "fit 85+");
const rubricBand = (row: TrackerRow) => scoreBand(row.rubric_score, [[7, "rubric under 7"]], "rubric 7+");

export function rowStage(row: TrackerRow): string {
  return responseCategory(row) === UNKNOWN ? UNKNOWN : row.stage;
}

const sent = (rows: TrackerRow[]) => rows.filter((row) => row.applied);
const count = (counts: Counts, key: string) => counts.get(key) ?? 0;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function summarize(rows: TrackerRow[], key: (row: TrackerRow) => string): [string, Counts][] {
  const groups = new Map<string, Counts>();
  for (const row of rows) {
    const counts = groups.get(key(row)) ?? new Map<string, number>();
    const stage = rowStage(row);
    counts.set(stage, count(counts, stage) + 1);
    groups.set(key(row), counts);
  }
  const total = (counts: Counts) => [...counts.values()].reduce((a, b) => a + b, 0);
  return [...groups.entries()].sort((a, b) => total(b[1]) - total(a[1]) || cmp(a[0], b[0]));
}

function rateText(counts: Counts): string {
  const responded = STAGES.filter((stage) => stage !== "no_response").reduce((sum, stage) => sum + count(counts, stage), 0);
  const known = responded + count(counts, "no_response");
  if (!known) return "n/a";
  return `${responded}/${known} (${Math.floor((100 * responded) / known)}%)`;
}

function renderTable(title: string, groups: [string, Counts][]): string[] {
  const columns = ["group", "n", "responded", ...STAGES, UNKNOWN];
  const lines = ["", title, `  ${columns.join(" | ")}`];
  for (const [name, counts] of groups) {
    const n = [...counts.values()].reduce((a, b) => a + b, 0);
    const cells = [name, String(n), rateText(counts), ...STAGES.map((stage) => String(count(counts, stage))), String(count(counts, UNKNOWN))];
    lines.push(`  ${cells.join(" | ")}`);
  }
  return lines;
}

function renderClaims(rows: TrackerRow[]): string[] {
  const progressed = rows.filter((row) => PROGRESSED.has(rowStage(row)));
  const withClaims = progressed.filter((row) => row.claim_ids?.length);
  const counts = new Map<string, number>();
  for (const row of withClaims) for (const id of new Set(row.claim_ids)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const lines = [
    "",
    "Claims seen in progressed applications (stage beyond screen_reject)",
    `  progressed: ${progressed.length}; with claim IDs: ${withClaims.length}; no claim IDs recorded: ${progressed.length - withClaims.length}`,
  ];
  for (const [id, n] of [...counts.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))) lines.push(`  ${id} | ${n}`);
  return lines;
}

export function renderReport(allRows: TrackerRow[]): string {
  const rows = sent(allRows);
  const known = rows.filter((row) => rowStage(row) !== UNKNOWN);
  const fitScored = rows.filter((row) => row.fit_score !== undefined && row.fit_score !== null).length;
  const rubricScored = rows.filter((row) => row.rubric_score !== undefined && row.rubric_score !== null).length;
  const lines = [
    "Feedback report (read-only)",
    HINT,
    "Unknown outcomes include missing stages and conflicting no_response records. The response rate excludes them.",
    `sent: ${rows.length} (not sent, excluded: ${allRows.length - rows.length}); with a stage: ${known.length}; unknown: ${rows.length - known.length}`,
    ...renderTable("By positioning", summarize(rows, (row) => row.positioning || NO_POSITIONING)),
    `scores recorded: fit ${fitScored} of ${rows.length} sent; rubric ${rubricScored} of ${rows.length} ` +
      "(older CVs predate the scores; the groups fill up as new CVs are accepted)",
    ...renderTable("By archetype", summarize(rows, (row) => row.archetype || NO_POSITIONING)),
    ...renderTable("By fit score band", summarize(rows, fitBand)),
    ...renderTable("By rubric score band", summarize(rows, rubricBand)),
    ...renderTable("By role family", summarize(rows, (row) => roleFamily(row.role ?? ""))),
    ...renderClaims(rows),
  ];
  return `${lines.join("\n")}\n`;
}

/** Sent rows without a reliable outcome. */
export function renderMissingStages(allRows: TrackerRow[]): string {
  const rows = sent(allRows);
  const missing = rows
    .filter((row) => rowStage(row) === UNKNOWN)
    .sort((a, b) => cmp((a.company ?? "").toLowerCase(), (b.company ?? "").toLowerCase()) || cmp((a.role ?? "").toLowerCase(), (b.role ?? "").toLowerCase()));
  const lines = [`${missing.length} of ${rows.length} sent rows have unknown outcomes (review the stage in the dashboard):`];
  for (const row of missing) lines.push(`  ${row.id || "?"}  [${row.status ?? ""}]  applied ${row.applied_date || "-"}`);
  return `${lines.join("\n")}\n`;
}
