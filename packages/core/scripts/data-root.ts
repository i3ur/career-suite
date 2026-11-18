/**
 * `npm run --silent data-root`: print the data folder's absolute path, so
 * agent skills and shell commands can find it. Exit 1 with a hint when it is
 * not set (see resolveDataRoot).
 */
import { DataRootError, resolveDataRoot } from "../src/data-root.ts";

try {
  console.log(resolveDataRoot());
} catch (error) {
  if (!(error instanceof DataRootError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
