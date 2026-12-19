#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { detectBankFormat } from "./bank-format.ts";
import { migrate } from "./migration/cli.ts";
import { inspect, maintain } from "./bank-v3/cli.ts";
import { FORMAT as V3 } from "./bank-v3/schemas.ts";
import { rejectMixedV2 } from "./versioned-bank.ts";
import { readBank } from "./bank/read.ts";
import { approveClaims } from "./bank-v2/approve.ts";
import { checkBank, summarize } from "./bank-v2/check.ts";
import { convertBank, type ConversionPlan } from "./bank-v2/convert.ts";
import { serializeEntity } from "./bank-v2/file.ts";
import { BANK_FILE, KINDS } from "./bank-v2/kinds.ts";
import { newClaim, NewClaimError, newRole, type NewClaimInput, type NewRoleInput } from "./bank-v2/new.ts";
import { readBankV2 } from "./bank-v2/read.ts";
import { bankStats, showEntity } from "./bank-v2/stats.ts";
import { renderReport } from "./bank-v2/report.ts";
import { BankFormatError } from "./bank-v2/read.ts";
import { DataInitError, initDataFolder } from "./data-init.ts";
import { DataRootError, DATA_POINTER_FILE, resolveBankDir, SUITE_ROOT } from "./data-root.ts";
import { dataFolder } from "./data-folder.ts";

const USAGE = `usage:
  bank stats [--bank DIR] [--json]
  bank show <ID> [--bank DIR]
  bank check [--bank DIR] [--strict] [--json]
  bank fmt [--bank DIR]
  bank preview --bank DIR --from FILE                 (v3, private JSON)
  bank apply --bank DIR --from FILE --preview TOKEN --confirmed-by-user
  bank recover --bank DIR
  bank approve <CLM-ID>... | --all [--bank DIR]
  bank new claim --from FILE [--dry-run] [--bank DIR] [--json]
  bank new role --from FILE [--dry-run] [--bank DIR] [--json]
  bank migrate rehearse --from V2_DIR --workspace NEW_TEMP_DIR [--plan FILE]
  bank migrate init|inventory|diff|refresh|preview|confirm|decline|stage|verify|activate|restore|status|recover
    [ID...] --workspace DIR [--plan FILE] [--preview TOKEN] [--confirmed-by-user]
    [--acknowledge-history] [--allow-disclosure-change] (synthetic rehearsal only)
  bank convert --to DIR [--bank DIR] [--plan FILE]
  bank init <DIR> [--format v2|v3]`;

function main(argv: string[]): number {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      workspace: { type: "string" },
      "acknowledge-history": { type: "boolean" },
      "allow-disclosure-change": { type: "boolean" },
      help: { type: "boolean" },
      preview: { type: "string" },
      "confirmed-by-user": { type: "boolean" },
      format: { type: "string" },
      bank: { type: "string" },
      json: { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
      to: { type: "string" },
      plan: { type: "string" },
      from: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const [command, ...rest] = positionals;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const bankDir = () => values.bank ?? resolveBankDir();

  try {
    if (command === "migrate") {
      if (values.bank || values.to || (values.from && rest[0] !== "rehearse") || values.all || values["dry-run"]) throw new Error(USAGE);
      const result = migrate(rest, values);
      console.log(JSON.stringify(result, null, 2));
      return typeof result === "object" && (("passed" in result && !result.passed) ||
        ("completeCoverage" in result && !result.completeCoverage)) ? 1 : 0;
    }
    if (command && ["preview", "apply", "recover"].includes(command)) {
      if (!values.bank || rest.length || values["dry-run"]) throw new Error(USAGE);
      const result = maintain(command, values.bank, values.from, values.preview, values["confirmed-by-user"]);
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    if (command && ["stats", "show", "check", "fmt", "new", "approve"].includes(command)) {
      const dir = bankDir();
      if (detectBankFormat(dir) === V3) {
        if (command === "new" || command === "approve") throw new Error("v2 command. Use preview and apply for v3.");
        if (rest.length !== (command === "show" ? 1 : 0) || values["dry-run"]) throw new Error(USAGE);
        inspect(command, dir, values.json, rest[0]);
        return 0;
      }
      rejectMixedV2(dir);
    }
  } catch (error) {
    const message = (error as Error).message;
    if (values.json && command === "check") {
      console.log(JSON.stringify({ errors: 1, warnings: 0, issues: [{ level: "error", code: "invalid-bank", message }] }));
    } else console.error(`bank: ${message}`);
    return 1;
  }
  if (command === "stats") {
    const bank = readBankV2(bankDir());
    const stats = bankStats(bank);
    if (values.json) {
      console.log(JSON.stringify(stats, null, 2));
      return 0;
    }
    console.log(`bank: ${stats.dir}${stats.format ? ` (${stats.format})` : ""}`);
    console.log(`entities ${stats.entities}`);
    for (const kind of KINDS) console.log(`  ${kind.padEnd(10)} ${stats.byKind[kind]}`);
    for (const issue of bank.issues) console.log(`issue: ${issue.file} ${issue.message}`);
    return 0;
  }
  if (command === "show" && rest[0]) {
    const found = showEntity(readBankV2(bankDir()), rest[0]);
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
      console.log(`bank check: ${bank.dir}: ${counts || "empty"}; ${summary.errors} errors, ${summary.warnings} warnings`);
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
  if (command === "new" && rest[0] === "claim" && rest.length === 1 && values.from) {
    const input = JSON.parse(readFileSync(values.from, "utf8")) as NewClaimInput;
    const dryRun = values["dry-run"];
    let result;
    try {
      result = newClaim(bankDir(), input, { dryRun });
    } catch (error) {
      if (!(error instanceof NewClaimError)) throw error;
      if (values.json) console.log(JSON.stringify({ ok: false, problems: error.problems }, null, 2));
      else for (const problem of error.problems) console.error(`bank new claim: ${problem}`);
      console.error("bank new claim: nothing written");
      return 1;
    }
    const { claim, note, texts, written } = result;
    if (values.json) {
      console.log(JSON.stringify({ ok: true, written, claim: { id: claim.id, file: claim.file }, note: { id: note.id, file: note.file }, texts }, null, 2));
      return 0;
    }
    console.log(`# ${note.file}\n${texts.note}\n# ${claim.file}\n${texts.claim}`);
    console.log(written ? `bank new claim: wrote ${claim.id} and ${note.id}` : "bank new claim: dry run, nothing written");
    return 0;
  }
  if (command === "new" && rest[0] === "role" && rest.length === 1 && values.from) {
    const input = JSON.parse(readFileSync(values.from, "utf8")) as NewRoleInput;
    let result;
    try {
      result = newRole(bankDir(), input, { dryRun: values["dry-run"] });
    } catch (error) {
      if (!(error instanceof NewClaimError)) throw error;
      if (values.json) console.log(JSON.stringify({ ok: false, problems: error.problems }, null, 2));
      else for (const problem of error.problems) console.error(`bank new role: ${problem}`);
      console.error("bank new role: nothing written");
      return 1;
    }
    if (values.json) {
      console.log(JSON.stringify({ ok: true, written: result.written, role: { id: result.role.id, file: result.role.file }, text: result.text }, null, 2));
      return 0;
    }
    console.log(`# ${result.role.file}\n${result.text}`);
    console.log(result.written ? `bank new role: wrote ${result.role.id}` : "bank new role: dry run, nothing written");
    return 0;
  }
  if (command === "convert" && values.to) {
    const dir = bankDir();
    if (existsSync(join(dir, BANK_FILE))) {
      throw new BankFormatError("convert accepts legacy banks only. This bank already has a format manifest.");
    }
    const old = readBank(dir);
    const plan: ConversionPlan = values.plan ? JSON.parse(readFileSync(values.plan, "utf8")) : {};
    const to = resolve(values.to);
    const log = convertBank(old, to, plan);
    const { issues } = checkBank(dataFolder(to).bank);
    const counts: Record<string, number> = { ...old.counts().byKind, notes: old.notes.length };
    const report = renderReport({ from: values.bank ?? "<data folder>/bank", to: values.to, oldCounts: counts, log, issues, date: new Date().toISOString().slice(0, 10) });
    writeFileSync(join(to, "REPORT.md"), report);
    const summary = summarize(issues);
    console.log(`converted into ${to}; bank check: ${summary.errors} errors, ${summary.warnings} warnings; see REPORT.md`);
    return 0;
  }
  if (command === "init" && rest.length === 1) {
    const format = values.format ?? "v2";
    if (format !== "v2" && format !== "v3") throw new DataInitError("Expected --format v2 or v3");
    const result = initDataFolder(rest[0]!, format);
    if (format === "v3") console.log("First intake required. Preview and confirm Person and Source together in bank/.");
    console.log(`bank init: made ${result.dir}${result.gitInit ? " (git init)" : ""}`);
    for (const path of result.created) console.log(`  ${path}`);
    console.log(`\nTo use it, write its path as the first line of ${join(SUITE_ROOT, DATA_POINTER_FILE)}`);
    console.log(`or export CAREER_DATA=${result.dir}. Check with: npm run --silent data-root -- --json`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof DataRootError || error instanceof BankFormatError || error instanceof DataInitError)) throw error;
  console.error(`bank: ${error.message}`);
  if (!(error instanceof DataInitError)) console.error("Check the data folder with: npm run --silent data-root -- --json");
  process.exitCode = 1;
}
