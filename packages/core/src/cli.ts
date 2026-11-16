#!/usr/bin/env node
/**
 * `npm run bank -- <command>`
 *   stats [--bank DIR] [--json]              record counts of today's bank
 *   show <ID> [--bank DIR]                   one record or note of today's bank, as JSON
 *   check [--bank DIR] [--strict] [--json]   check a Bank v2 folder; exit 1 on errors
 *   fmt [--bank DIR]                         rewrite every Bank v2 entity in canonical form
 *   approve <CLM-ID>... | --all [--bank DIR] stamp Claims' current wordings as approved
 *   convert --to DIR [--bank DIR] [--plan FILE]
 *                                            convert today's bank into Bank v2 under DIR, with REPORT.md
 * The bank defaults to <data folder>/bank (see resolveDataRoot).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { RECORD_KINDS } from "./bank/kinds.ts";
import { readBank } from "./bank/read.ts";
import { approveClaims } from "./bank-v2/approve.ts";
import { checkBank, summarize } from "./bank-v2/check.ts";
import { convertBank, type ConversionPlan } from "./bank-v2/convert.ts";
import { serializeEntity } from "./bank-v2/file.ts";
import { readBankV2 } from "./bank-v2/read.ts";
import { renderReport } from "./bank-v2/report.ts";
import { resolveBankDir } from "./data-root.ts";

const USAGE = `usage:
  bank stats [--bank DIR] [--json]
  bank show <ID> [--bank DIR]
  bank check [--bank DIR] [--strict] [--json]
  bank fmt [--bank DIR]
  bank approve <CLM-ID>... | --all [--bank DIR]
  bank convert --to DIR [--bank DIR] [--plan FILE]`;

function main(argv: string[]): number {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      bank: { type: "string" },
      json: { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
      to: { type: "string" },
      plan: { type: "string" },
    },
  });
  const [command, ...rest] = positionals;
  const bankDir = () => values.bank ?? resolveBankDir();

  if (command === "stats") {
    const bank = readBank(bankDir());
    const counts = bank.counts();
    if (values.json) {
      console.log(JSON.stringify({ ...counts, issues: bank.issues.length }, null, 2));
      return 0;
    }
    console.log(`bank: ${bank.dir}`);
    console.log(`files ${counts.files}, records ${counts.records}, notes ${counts.notes}`);
    for (const kind of RECORD_KINDS) console.log(`  ${kind.padEnd(12)} ${counts.byKind[kind]}`);
    for (const issue of bank.issues) console.log(`issue: ${issue.file}:${issue.line} ${issue.message}`);
    return 0;
  }
  if (command === "show" && rest[0]) {
    const bank = readBank(bankDir());
    const found = bank.get(rest[0]) ?? bank.note(rest[0]);
    if (!found) {
      console.error(`not found: ${rest[0]}`);
      return 1;
    }
    console.log(JSON.stringify(found, null, 2));
    return 0;
  }
  if (command === "check") {
    const { bank, issues } = checkBank(bankDir(), { strict: values.strict });
    const summary = summarize(issues);
    if (values.json) {
      console.log(JSON.stringify({ ...summary, issues }, null, 2));
    } else {
      for (const issue of issues) console.log(`${issue.level}: ${issue.file}: [${issue.code}] ${issue.message}`);
      const counts = Object.entries(bank.counts()).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ");
      console.log(`bank check: ${bank.dir}: ${counts}; ${summary.errors} errors, ${summary.warnings} warnings`);
    }
    return summary.errors > 0 ? 1 : 0;
  }
  if (command === "fmt") {
    const bank = readBankV2(bankDir());
    let changed = 0;
    for (const entity of bank.entities) {
      const text = serializeEntity(entity);
      if (text !== entity.text) {
        writeFileSync(join(bank.dir, entity.file), text);
        changed++;
      }
    }
    console.log(`bank fmt: ${changed} of ${bank.entities.length} files rewritten`);
    return 0;
  }
  if (command === "approve" && (values.all ? rest.length === 0 : rest.length > 0)) {
    const result = approveClaims(bankDir(), values.all ? { all: true } : { ids: rest });
    for (const id of result.approved) console.log(`approved ${id}`);
    for (const { id, reason } of result.refused) console.error(`not approved ${id}: ${reason}`);
    console.log(`bank approve: ${result.approved.length} stamped, ${result.unchanged.length} already current, ${result.refused.length} refused`);
    return result.refused.length > 0 ? 1 : 0;
  }
  if (command === "convert" && values.to) {
    const old = readBank(bankDir());
    const plan: ConversionPlan = values.plan ? JSON.parse(readFileSync(values.plan, "utf8")) : {};
    const to = resolve(values.to);
    const log = convertBank(old, to, plan);
    const { issues } = checkBank(join(to, "bank"));
    const counts: Record<string, number> = { ...old.counts().byKind, notes: old.notes.length };
    const report = renderReport({ from: values.bank ?? "<data folder>/bank", to: values.to, oldCounts: counts, log, issues, date: new Date().toISOString().slice(0, 10) });
    writeFileSync(join(to, "REPORT.md"), report);
    const summary = summarize(issues);
    console.log(`converted into ${to}; bank check: ${summary.errors} errors, ${summary.warnings} warnings; see REPORT.md`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

process.exitCode = main(process.argv.slice(2));
