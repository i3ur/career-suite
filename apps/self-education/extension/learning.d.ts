import type { Group } from "./rules.js";
export type Entry = { n: number; shown: number; saved: number };
export type Stats = Record<string, Entry>;
export const DECAY: number;
export const MIN_OBSERVATIONS: number;
export const TICK_RATIO: number;
export const SKIP_RATIO: number;
export function record(stats: Stats, key: string, saved: boolean): Stats;
export function recordAll(stats: Stats, observations: { key: string; saved: boolean }[]): Stats;
export function decide(entry?: Entry): "tick" | "skip" | null;
export function classifyTab(url: string, stats?: Stats): { group: Group; ticked: boolean; reason: string; siteKey: string };
export function initialSelection(
  tabs: { url: string }[],
  savedUrls: { has(url: string): boolean },
  info: Map<string, { ticked: boolean }>,
): string[];
