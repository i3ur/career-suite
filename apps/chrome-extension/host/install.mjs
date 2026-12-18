// `npm run extension:install`: let the Chrome extension start the server (macOS and Linux).
// Writes two files to Chrome's NativeMessagingHosts folder, outside the repo:
//   career_suite.home.json  the host manifest, allowed only for this extension's id
//   career_suite.home.sh    a wrapper with this Node's path: Chrome starts hosts without your shell's PATH
// `npm run extension:install -- --uninstall` removes them.
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "career_suite.home";
const HERE = dirname(fileURLToPath(import.meta.url));

const folders = {
  darwin: join(homedir(), "Library/Application Support/Google/Chrome/NativeMessagingHosts"),
  linux: join(homedir(), ".config/google-chrome/NativeMessagingHosts"),
};
const folder = folders[process.platform];
if (!folder) {
  console.error(`Not supported on ${process.platform}: only macOS and Linux.`);
  process.exit(1);
}
const manifestFile = join(folder, `${NAME}.json`);
const wrapperFile = join(folder, `${NAME}.sh`);

if (process.argv.includes("--uninstall")) {
  rmSync(manifestFile, { force: true });
  rmSync(wrapperFile, { force: true });
  console.log(`Removed ${manifestFile} and ${wrapperFile}`);
  process.exit(0);
}

/** Chrome's id for an extension with this "key": sha256 of the key, first 32 hex digits as a-p. */
function extensionId(key) {
  const hex = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

const { key } = JSON.parse(readFileSync(join(HERE, "../manifest.json"), "utf8"));
const id = extensionId(key);

mkdirSync(folder, { recursive: true });
writeFileSync(
  wrapperFile,
  `#!/bin/sh\nexport PATH=${JSON.stringify(dirname(process.execPath))}:"$PATH"\nexec node ${JSON.stringify(join(HERE, "host.mjs"))}\n`,
);
chmodSync(wrapperFile, 0o755);
writeFileSync(
  manifestFile,
  JSON.stringify(
    {
      name: NAME,
      description: "Starts the Career Suite home server",
      path: wrapperFile,
      type: "stdio",
      allowed_origins: [`chrome-extension://${id}/`],
    },
    null,
    2,
  ) + "\n",
);
console.log(`Installed for extension ${id}: ${manifestFile}`);
console.log("Reload the extension in chrome://extensions. Its Start button now works.");
