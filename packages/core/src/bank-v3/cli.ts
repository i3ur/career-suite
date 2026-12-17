import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { readBankV3 } from "./bank.ts";
import { entityPath, serializeChecked } from "./file.ts";
import { applyProposal, previewProposal } from "./proposal.ts";
import { FORMAT, kinds } from "./schemas.ts";
import { checkLocation } from "../bank-location.ts";
import { inventory, publish, recover, type Changes } from "./transaction.ts";

export function maintain(command: string, dir: string, from?: string, token?: string, confirmed = false) {
  dir = resolve(dir);
  if (command === "recover") return { status: recover(dir) };
  if (!from) throw new Error("--from FILE required");
  const file = realpathSync(from);
  if (existsSync(dir) && file.startsWith(realpathSync(dir) + sep)) throw new Error("Keep proposals outside the bank");
  const input: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (command === "preview") return previewProposal(dir, input);
  if (!token) throw new Error("--preview TOKEN required");
  return { written: applyProposal(dir, input, token, confirmed) };
}

export function inspect(command: string, directory: string, json: boolean, id?: string) {
  const dir = resolve(directory);
  if (command === "fmt") checkLocation(dir);
  const snapshot = command === "fmt" ? inventory(dir) : undefined;
  const { entities, knowledge } = readBankV3(dir);
  if (command === "show") {
    if (!id) throw new Error("Record ID required");
    const entity = knowledge.get(id);
    console.log(JSON.stringify({ file: entityPath(entity), ...entity }, null, 2));
  } else if (command === "stats") {
    const byKind = Object.fromEntries(kinds.map(kind => [kind, entities.filter(e => e.frontmatter.kind === kind).length]));
    if (json) console.log(JSON.stringify({ dir, format: FORMAT, entities: entities.length, byKind, issues: 0 }));
    else {
      console.log(`bank: ${dir} (${FORMAT})\nentities ${entities.length}`);
      for (const kind of kinds) console.log(`  ${kind.padEnd(16)} ${byKind[kind]}`);
    }
  } else if (snapshot) {
    const changes: Changes = new Map();
    for (const entity of entities) {
      const file = entityPath(entity);
      const text = serializeChecked(entity);
      if (text !== readFileSync(join(dir, file), "utf8")) changes.set(file, text);
    }
    if (changes.size) publish(dir, snapshot, changes);
    console.log(`bank fmt: ${changes.size} of ${entities.length} files rewritten`);
  } else {
    console.log(json ? JSON.stringify({ errors: 0, warnings: 0, issues: [] })
      : `bank check: ${dir}: ${entities.length} records, 0 errors, 0 warnings`);
  }
}
