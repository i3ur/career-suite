/**
 * Applications CLI. Run from the career-suite root with the npm scripts:
 *
 *   npm run applications:scan [-- --date YYYY-MM-DD] [--prune [--prune-with-state]]
 *   npm run applications                     scan, then serve the dashboard and open it
 *   npm run applications:report [-- --missing]
 *   npm run applications:cv -- list <row-id> | set <row-id> <N|path> [--applied] [--date D] | clear <row-id> | missing   [--json]
 *   npm run applications:prep -- init|prompt|path --row-id <id> [--new-version]
 *
 * Every command takes --applications <dir> (default: applications/ in the
 * data folder); prep and serve take --bank <dir>.
 */
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { clearCv, listCvs, missingCvs, setCv } from "./cv-link.ts";
import { temporaryAnswers, PrepError, packForRowId } from "./prep.ts";
import { renderMissingStages, renderReport } from "./report.ts";
import { updateTracker } from "./scan.ts";
import { DEFAULT_PORT, createTrackerServer } from "./server.ts";
import { TrackerError, applicationsDir, readTracker, trackerPath } from "./tracker.ts";
import { applicationBankDir, applicationsFolder, dataRootOf } from "@career/core";

const USAGE = `usage: applications <command>
  scan [--date YYYY-MM-DD] [--prune [--prune-with-state]]   rescan applications/, write tracker.json and tracker.md
  serve [--port ${DEFAULT_PORT}] [--scan] [--open]                 the dashboard on 127.0.0.1
  report [--missing]                                        outcome report; --missing lists sent rows with no stage
  cv list <row-id>                                          the row's CV and the CV files in its company folder, numbered
  cv set <row-id> <N|path> [--applied] [--date YYYY-MM-DD]  store the CV that was sent; --applied also marks the row applied
  cv clear <row-id>                                         remove the row's CV
  cv missing                                                applied rows with no CV
  prep answers|init|prompt|path --row-id <id> [--new-version]       interview prep pack
Options: --applications <dir>, --bank <dir>, --json`;

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  spawn(command, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      applications: { type: "string" },
      "applications-dir": { type: "string" },
      bank: { type: "string" },
      json: { type: "boolean" },
      date: { type: "string" },
      prune: { type: "boolean" },
      "prune-with-state": { type: "boolean" },
      port: { type: "string" },
      scan: { type: "boolean" },
      open: { type: "boolean" },
      missing: { type: "boolean" },
      applied: { type: "boolean" },
      "row-id": { type: "string" },
      "new-version": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return command || values.help ? 0 : 2;
  }
  const given = values.applications ?? values["applications-dir"];
  const dir = resolve(given ?? applicationsDir());
  const bank = () => {
    const root = dataRootOf(dir);
    applicationBankDir(root, process.env.BANK_PATH);
    return applicationBankDir(root, values.bank);
  };
  if (command === "serve" || command === "prep") {
    try { bank(); } catch (error) { console.error(String(error)); return 2; }
  }

  switch (command) {
    case "scan": {
      if (values["prune-with-state"] && !values.prune) {
        console.error("error: --prune-with-state needs --prune");
        return 2;
      }
      updateTracker(dir, { date: values.date, prune: values.prune, pruneWithState: values["prune-with-state"] });
      console.log(applicationsFolder(dir).trackerExport);
      console.log(trackerPath(dir));
      return 0;
    }

    case "serve": {
      if (values.scan || !existsSync(trackerPath(dir))) updateTracker(dir);
      const port = values.port ? Number(values.port) : DEFAULT_PORT;
      const url = `http://127.0.0.1:${port}/`;
      const server = createTrackerServer({ applications: dir, bank: bank() });
      return await new Promise<number>((done) => {
        server.once("error", (error) => {
          console.error(`could not bind ${url}: ${error.message}`);
          done(1);
        });
        server.listen(port, "127.0.0.1", () => {
          console.log(url);
          console.log(`tracker: ${trackerPath(dir)}`);
          if (values.open) openBrowser(url);
        });
      });
    }

    case "report": {
      if (!existsSync(trackerPath(dir))) {
        console.error(`ERROR: ${trackerPath(dir)} not found; run npm run applications:scan first`);
        return 2;
      }
      const rows = readTracker(dir).rows;
      process.stdout.write(values.missing ? renderMissingStages(rows) : renderReport(rows));
      return 0;
    }

    case "cv": {
      const [sub, rowId, file] = rest;
      // Scan lines go to stderr so --json output stays one JSON document.
      const log = (line: string) => console.error(line);
      try {
        if (sub === "list" && rowId) {
          const result = listCvs(dir, rowId);
          if (values.json) print(result);
          else {
            console.log(`${result.company} — ${result.role} (${result.status})`);
            console.log(`CV: ${result.cv_file ?? "none"}`);
            result.candidates.forEach((path, i) => console.log(`  ${i + 1}. ${path}${path === result.cv_file ? "  (current)" : ""}`));
            if (!result.candidates.length) console.log("  no PDF or DOCX in this company folder");
          }
        } else if (sub === "set" && rowId && file) {
          const row = setCv(dir, rowId, file, { applied: values.applied, appliedDate: values.date, log });
          if (values.json) print(row);
          else console.log(`${row.id}: CV ${row.cv_file}`);
        } else if (sub === "clear" && rowId) {
          const row = clearCv(dir, rowId, { log });
          if (values.json) print(row);
          else console.log(`${row.id}: no CV`);
        } else if (sub === "missing") {
          const rows = missingCvs(dir);
          if (values.json) print(rows);
          else {
            for (const row of rows) console.log(`${row.id}  (${row.status})`);
            console.log(`${rows.length} applied row(s) without a CV`);
          }
        } else {
          console.error(USAGE);
          return 2;
        }
      } catch (error) {
        if (!(error instanceof TrackerError)) throw error;
        if (values.json) console.log(JSON.stringify({ error: error.message }));
        else console.error(`error: ${error.message}`);
        return 1;
      }
      return 0;
    }

    case "prep": {
      const [sub] = rest;
      if (sub === "answers" && values["row-id"]) {
        console.log(await temporaryAnswers(dir, bank(), values["row-id"]));
        return 0;
      }
      if ((sub !== "init" && sub !== "prompt" && sub !== "path") || !values["row-id"]) {
        console.error(USAGE);
        return 2;
      }
      if (!existsSync(dir) || !statSync(dir).isDirectory()) {
        console.error(`ERROR: applications path is not a directory: ${dir}`);
        return 2;
      }
      try {
        const result = packForRowId({ applications: dir, bank: bank() }, values["row-id"], sub, { newVersion: values["new-version"] });
        console.log(JSON.stringify(result));
        return 0;
      } catch (error) {
        if (!(error instanceof PrepError)) throw error;
        console.error(`ERROR: ${error.message}`);
        return error.code;
      }
    }

    default:
      console.error(USAGE);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
