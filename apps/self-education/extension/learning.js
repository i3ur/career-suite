// Per-site learning from past Save clicks. Pure: callers load/save the stats object.
// stats: { [siteKey]: { n, shown, saved } } with exponentially decayed shown/saved.
import { classify } from "./rules.js";

export const DECAY = 0.8;
export const MIN_OBSERVATIONS = 3;
export const TICK_RATIO = 0.7;
export const SKIP_RATIO = 0.2;

/** Record one observation (tab shown; saved or not). Returns a new stats object. */
export function record(stats, key, saved) {
  const old = stats[key] ?? { n: 0, shown: 0, saved: 0 };
  return { ...stats, [key]: { n: old.n + 1, shown: old.shown * DECAY + 1, saved: old.saved * DECAY + (saved ? 1 : 0) } };
}

/** Apply a batch of {key, saved} observations. */
export function recordAll(stats, observations) {
  return observations.reduce((s, o) => record(s, o.key, o.saved), stats);
}

/** "tick" | "skip" | null for a site's learned entry. */
export function decide(entry) {
  if (!entry || entry.n < MIN_OBSERVATIONS || entry.shown <= 0) return null;
  const ratio = entry.saved / entry.shown;
  if (ratio >= TICK_RATIO) return "tick";
  if (ratio <= SKIP_RATIO) return "skip";
  return null;
}

/**
 * Final grouping of one tab: rules, overridden by learning, except mixed hosts
 * with no account in the URL, which always stay in "call".
 * -> { group, ticked, reason, siteKey }
 */
export function classifyTab(url, stats = {}) {
  const r = classify(url);
  const siteKey = r.site.key;
  if (r.mixed && !r.site.hasAccount && r.group === "call") return { group: "call", ticked: false, reason: r.reason, siteKey };
  const learned = decide(stats[siteKey]);
  if (learned === "tick") return { group: "suggested", ticked: true, reason: "you usually save these", siteKey };
  if (learned === "skip") return { group: r.group === "work" ? "work" : "other", ticked: false, reason: "you usually skip these", siteKey };
  return { group: r.group, ticked: r.group === "suggested", reason: r.reason, siteKey };
}

/**
 * URLs ticked when the popup opens, in both modes: not already in the library,
 * and ticked by classifyTab. info: Map(url -> classifyTab result).
 */
export function initialSelection(tabs, savedUrls, info) {
  return tabs.filter((t) => !savedUrls.has(t.url) && info.get(t.url)?.ticked).map((t) => t.url);
}
