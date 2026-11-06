#!/usr/bin/env node
/**
 * `npm run bank -- <command>`: read-only look at the bank.
 *   stats [--bank DIR] [--json]   record counts per kind
 *   show <ID> [--bank DIR]        one record or note, as JSON
 * The bank defaults to <data folder>/bank (see resolveDataRoot).
 */
import { parseArgs } from "node:util";
import { RECORD_KINDS } from "./bank/kinds.ts";
import { readBank } from "./bank/read.ts";
import { resolveBankDir } from "./data-root.ts";

function main(argv: string[]): number {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { bank: { type: "string" }, json: { type: "boolean", default: false } },
  });
  const [command, ...rest] = positionals;
  const bank = readBank(values.bank ?? resolveBankDir());
  if (command === "stats") {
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
    const found = bank.get(rest[0]) ?? bank.note(rest[0]);
    if (!found) {
      console.error(`not found: ${rest[0]}`);
      return 1;
    }
    console.log(JSON.stringify(found, null, 2));
    return 0;
  }
  console.error("usage: bank stats [--bank DIR] [--json] | bank show <ID> [--bank DIR]");
  return 2;
}

process.exitCode = main(process.argv.slice(2));
