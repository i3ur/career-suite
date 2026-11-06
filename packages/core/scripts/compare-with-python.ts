/**
 * Checks that the TypeScript reader sees the same bank as Career Tracker's
 * Python validator: same files, same records in the same order, same field
 * values, same notes.
 *
 *   npm run bank:compare -- [--bank DIR] [--career-tracker DIR] [--python BIN]
 *
 * Defaults: <data folder>/bank, ~/work/career-tracker, python3.
 * Not part of `npm run check`: it needs Career Tracker and the real data.
 */
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RECORD_KINDS, readBank, resolveBankDir } from "../src/index.ts";

interface PythonDump {
  files: string[];
  records: { kind: string; id: string; fields: Record<string, string[]> }[];
  notes: Record<string, Record<string, string[]>>;
}

const { values } = parseArgs({
  options: {
    bank: { type: "string" },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
    python: { type: "string", default: process.env.PYTHON ?? "python3" },
  },
});
const bankDir = values.bank ?? resolveBankDir();
const script = join(dirname(fileURLToPath(import.meta.url)), "dump_bank.py");
const python: PythonDump = JSON.parse(
  execFileSync(values.python, [script, join(values["career-tracker"], "tools"), bankDir], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  }),
);
const bank = readBank(bankDir);

const problems: string[] = [];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

if (!same(python.files, bank.files)) problems.push(`files differ:\n  python ${python.files.join(", ")}\n  ts     ${bank.files.join(", ")}`);
const length = Math.max(python.records.length, bank.records.length);
for (let i = 0; i < length && problems.length < 20; i++) {
  const p = python.records[i];
  const t = bank.records[i];
  const ts = t && { kind: t.kind, id: t.id, fields: t.fields };
  if (!same(p, ts)) problems.push(`record ${i}: python ${JSON.stringify(p)}\n  ts ${JSON.stringify(ts)}`);
}
const tsNotes = Object.fromEntries(bank.notes.map((note) => [note.id, note.fields]));
if (!same(Object.keys(python.notes), Object.keys(tsNotes))) problems.push("note ids differ");
for (const [id, fields] of Object.entries(python.notes)) {
  if (!same(fields, tsNotes[id])) problems.push(`note ${id}: fields differ`);
}

const count = (kind: string) => python.records.filter((r) => r.kind === kind).length;
const counts = bank.counts();
console.log(`bank: ${bank.dir}`);
console.log(`${"".padEnd(12)} ${"python".padStart(7)} ${"ts".padStart(7)}`);
console.log(`${"files".padEnd(12)} ${String(python.files.length).padStart(7)} ${String(counts.files).padStart(7)}`);
for (const kind of RECORD_KINDS) {
  console.log(`${kind.padEnd(12)} ${String(count(kind)).padStart(7)} ${String(counts.byKind[kind]).padStart(7)}`);
}
console.log(`${"records".padEnd(12)} ${String(python.records.length).padStart(7)} ${String(counts.records).padStart(7)}`);
console.log(`${"notes".padEnd(12)} ${String(Object.keys(python.notes).length).padStart(7)} ${String(counts.notes).padStart(7)}`);

if (problems.length) {
  console.error(`\nMISMATCH (${problems.length}${problems.length >= 20 ? "+" : ""}):\n${problems.join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("\nmatch: every file, record, field value and note agrees with the Python validator");
}
