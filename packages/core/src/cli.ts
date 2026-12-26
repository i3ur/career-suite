#!/usr/bin/env node
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BankFormatError } from "./bank-format.ts";
import { inspect, maintain } from "./bank-v3/cli.ts";
import { DataInitError, initDataFolder } from "./data-init.ts";
import { DataRootError, DATA_POINTER_FILE, resolveBankDir, SUITE_ROOT } from "./data-root.ts";

const USAGE = `usage:
  bank init <DIR>                                     a new data folder, ready for first intake
  bank stats [--bank DIR] [--json]
  bank show <ID> [--bank DIR]
  bank check [--bank DIR] [--strict] [--json]
  bank fmt [--bank DIR]
  bank preview --bank DIR --from FILE                 (private JSON, kept outside the bank)
  bank apply --bank DIR --from FILE --preview TOKEN --confirmed-by-user
  bank recover --bank DIR`;

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: "boolean" },
      bank: { type: "string" },
      from: { type: "string" },
      preview: { type: "string" },
      "confirmed-by-user": { type: "boolean" },
      json: { type: "boolean", default: false },
      // Every check is strict. The flag stays valid for scripts that pass it.
      strict: { type: "boolean", default: false },
    },
  });

function main(argv: string[]): number {
  let parsed;
  try {
    parsed = parse(argv);
  } catch (error) {
    console.error(`bank: ${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { positionals, values } = parsed;
  const [command, ...rest] = positionals;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  try {
    if (command && ["preview", "apply", "recover"].includes(command) && values.bank && !rest.length) {
      const result = maintain(command, values.bank, values.from, values.preview, values["confirmed-by-user"]);
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    if (command && ["stats", "show", "check", "fmt"].includes(command) && rest.length === (command === "show" ? 1 : 0)) {
      inspect(command, values.bank ?? resolveBankDir(), values.json, rest[0]);
      return 0;
    }
  } catch (error) {
    const message = (error as Error).message;
    if (values.json && command === "check") {
      console.log(JSON.stringify({ errors: 1, warnings: 0, issues: [{ level: "error", code: "invalid-bank", message }] }));
    } else console.error(`bank: ${message}`);
    if (error instanceof DataRootError) console.error("Check the data folder with: npm run --silent data-root -- --json");
    return 1;
  }
  if (command === "init" && rest.length === 1) {
    const result = initDataFolder(rest[0]!);
    console.log("First intake required. Preview and confirm Person and Source together in bank/.");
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
  if (!(error instanceof DataInitError || error instanceof BankFormatError)) throw error;
  console.error(`bank: ${error.message}`);
  process.exitCode = 1;
}
