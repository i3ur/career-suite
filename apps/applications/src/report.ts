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
 *
 * The CLI and the dashboard both use `outcomeSummary` for counts and rates.
 */
import { responseCategory } from "./classify.ts";
import { validReminderDate } from "./reminders.ts";
import { STAGES, TrackerError, type TrackerRow } from "./tracker.ts";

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
/** HINT speaks of tens of applications: below this many known outcomes the dashboard shows it. */
const SMALL_SAMPLE = 100;

export const OUTCOMES = ["sent", "unknown", "known", "no_response", "responded", "progressed", "offer"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface OutcomeSummary {
  /** The applications behind each count. */
  ids: Record<Outcome, string[]>;
  counts: Record<Outcome, number>;
  /** Responded out of known, as a whole percentage rounded down. null when nothing is known. */
  rate: number | null;
}

export interface ReportFilters {
  /** Inclusive applied_date bounds, YYYY-MM-DD. */
  from?: string;
  to?: string;
  positioning?: string;
  family?: string;
}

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
const positioningOf = (row: TrackerRow) => row.positioning || NO_POSITIONING;
const familyOf = (row: TrackerRow) => roleFamily(row.role ?? "");
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function outcomeSummary(rows: TrackerRow[]): OutcomeSummary {
  const ids: OutcomeSummary["ids"] = { sent: [], unknown: [], known: [], no_response: [], responded: [], progressed: [], offer: [] };
  for (const row of sent(rows)) {
    const response = responseCategory(row);
    ids.sent.push(row.id);
    ids[response].push(row.id);
    if (response !== UNKNOWN) ids.known.push(row.id);
    if (response === "responded" && PROGRESSED.has(row.stage)) ids.progressed.push(row.id);
    if (response === "responded" && row.stage === "offer") ids.offer.push(row.id);
  }
  const counts = Object.fromEntries(OUTCOMES.map((key) => [key, ids[key].length])) as OutcomeSummary["counts"];
  return { ids, counts, rate: counts.known ? Math.floor((100 * counts.responded) / counts.known) : null };
}

/** Sent rows matching every filter. A date bound leaves out rows without a valid applied date. */
export function filterSent(rows: TrackerRow[], filters: ReportFilters): TrackerRow[] {
  const { from, to, positioning, family } = filters;
  for (const date of [from, to]) if (date && !validReminderDate(date)) throw new TrackerError("Choose a valid calendar date.");
  if (from && to && from > to) throw new TrackerError("The start date must be on or before the end date.");
  return sent(rows).filter((row) => {
    const date = row.applied_date;
    if ((from || to) && !validReminderDate(date)) return false;
    return (!from || date >= from) && (!to || date <= to) &&
      (!positioning || positioningOf(row) === positioning) && (!family || familyOf(row) === family);
  });
}

/** The dashboard's report. Choices come from all sent rows, so an empty selection can be changed. */
export function outcomeReport(rows: TrackerRow[], filters: ReportFilters = {}) {
  const summary = outcomeSummary(filterSent(rows, filters));
  const choices = (key: (row: TrackerRow) => string) => [...new Set(sent(rows).map(key))].sort(cmp);
  return {
    ...summary,
    choices: { positioning: choices(positioningOf), family: choices(familyOf) },
    hint: summary.counts.known > 0 && summary.counts.known < SMALL_SAMPLE ? HINT : null,
  };
}

function groupBy(rows: TrackerRow[], key: (row: TrackerRow) => string): [string, TrackerRow[]][] {
  const groups = new Map<string, TrackerRow[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0]));
}

function rateText({ counts, rate }: OutcomeSummary): string {
  return rate === null ? "n/a" : `${counts.responded}/${counts.known} (${rate}%)`;
}

function renderTable(title: string, groups: [string, TrackerRow[]][]): string[] {
  const lines = ["", title, `  ${["group", "n", "responded", ...STAGES, UNKNOWN].join(" | ")}`];
  for (const [name, rows] of groups) {
    const stages = [...STAGES, UNKNOWN].map((stage) => rows.filter((row) => rowStage(row) === stage).length);
    lines.push(`  ${[name, rows.length, rateText(outcomeSummary(rows)), ...stages].join(" | ")}`);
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
  const summary = outcomeSummary(rows);
  const { counts } = summary;
  const fitScored = rows.filter((row) => row.fit_score !== undefined && row.fit_score !== null).length;
  const rubricScored = rows.filter((row) => row.rubric_score !== undefined && row.rubric_score !== null).length;
  const lines = [
    "Feedback report (read-only)",
    HINT,
    "Unknown outcomes include missing stages and conflicting no_response records. The response rate excludes them.",
    `sent: ${rows.length} (not sent, excluded: ${allRows.length - rows.length}); with a stage: ${counts.known}; unknown: ${counts.unknown}`,
    `responded: ${counts.responded}; progressed: ${counts.progressed}; offers: ${counts.offer}; no response: ${counts.no_response}`,
    `response rate: ${rateText(summary)}; unknown: ${counts.unknown}`,
    ...renderTable("By positioning", groupBy(rows, positioningOf)),
    `scores recorded: fit ${fitScored} of ${rows.length} sent; rubric ${rubricScored} of ${rows.length} ` +
      "(older CVs predate the scores; the groups fill up as new CVs are accepted)",
    ...renderTable("By archetype", groupBy(rows, (row) => row.archetype || NO_POSITIONING)),
    ...renderTable("By fit score band", groupBy(rows, fitBand)),
    ...renderTable("By rubric score band", groupBy(rows, rubricBand)),
    ...renderTable("By role family", groupBy(rows, familyOf)),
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
