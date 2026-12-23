import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach } from "vitest";
import { updateTracker } from "../src/scan.ts";
import type { Tracker, TrackerRow } from "../src/tracker.ts";

/** The synthetic sample bank. */
const SAMPLE_BANK = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/core/test/fixtures/sample-bank");

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fresh data folder in the temp dir; `withBank` copies the sample bank into it. */
export function tempData(options: { withBank?: boolean } = {}): { root: string; apps: string; bank: string } {
  const root = mkdtempSync(join(tmpdir(), "applications-"));
  made.push(root);
  const apps = join(root, "applications");
  mkdirSync(apps, { recursive: true });
  const bank = join(root, "bank");
  if (options.withBank) cpSync(SAMPLE_BANK, bank, { recursive: true });
  return { root, apps, bank };
}

export function write(path: string, text: string | Buffer): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

export function readJson(apps: string): Tracker {
  return JSON.parse(readFileSync(join(apps, "tracker.json"), "utf8")) as Tracker;
}

export function rowsById(apps: string): Record<string, TrackerRow> {
  return Object.fromEntries(readJson(apps).rows.map((row) => [row.id, row]));
}

/** Changes fields of one row in tracker.json, as the dashboard or a person would. */
export function setFields(apps: string, id: string, fields: Record<string, unknown>): void {
  const tracker = readJson(apps);
  for (const row of tracker.rows) if (row.id === id) Object.assign(row, fields);
  writeFileSync(join(apps, "tracker.json"), JSON.stringify(tracker));
}

/** Runs the scan and returns what it printed. */
export function scan(apps: string, options: Parameters<typeof updateTracker>[1] = {}): string {
  const lines: string[] = [];
  updateTracker(apps, { date: "2026-09-02", ...options, log: (line) => lines.push(line) });
  return lines.join("\n");
}
