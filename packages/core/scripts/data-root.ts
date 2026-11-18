/**
 * `npm run --silent data-root`: print the data folder's absolute path, so
 * agent skills and shell commands can find it. Exit 1 with a hint when it is
 * not set or not a folder (see resolveDataRoot).
 *
 * `npm run --silent data-root -- --json`: print the data folder's state as
 * JSON (see dataStatus): `state` is one of no-folder, folder-missing, no-bank,
 * bad-bank, ok, with `path`, `bankDir`, `source` and a one-line `message`.
 * Exit 0 only when the state is ok.
 */
import { dataStatus } from "../src/data-root.ts";

const status = dataStatus();
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(status, null, 2));
  process.exitCode = status.state === "ok" ? 0 : 1;
} else if (status.state === "no-folder" || status.state === "folder-missing") {
  console.error(status.message);
  process.exitCode = 1;
} else {
  console.log(status.path);
}
