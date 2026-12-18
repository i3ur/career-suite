import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { checkBankRoot } from "../bank-location.ts";
import { detectBankFormat } from "../bank-format.ts";
import { entityPath, parseEntityFile } from "./file.ts";
import { FORMAT, type Entity } from "./schemas.ts";
import { indexValidated } from "./knowledge.ts";

export const retiredFile = ".retired.json";
export function entryIds(entity?: Entity) {
  if (!entity) return [];
  const f = entity.frontmatter;
  const collections = f.kind === "person" ? ["contacts", "languages", "education", "credentials", "profiles"]
    : f.kind === "skill" ? ["usage"] : [];
  return collections.flatMap(name => Object.keys(Reflect.get(f, name) ?? {}).map(key => `${f.id}.${name}.${key}`));
}

function requireV3(dir: string) {
  if (detectBankFormat(dir) !== FORMAT) throw new Error(`bank.md: format: expected ${FORMAT}`);
}

export function markdownFiles(dir: string): string[] {
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  if (entries.some(entry => entry.isSymbolicLink())) throw new Error("Unsupported symbolic link inside the bank");
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
    .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter(file => file !== "bank.md").sort();
}

export function readBankV3(bankDir: string) {
  const dir = resolve(bankDir);
  checkBankRoot(dir);
  const directory = statSync(dir, { bigint: true });
  function checkSnapshot() {
    if (existsSync(dir + ".lock") || statSync(dir, { bigint: true }).ino !== directory.ino) {
      throw new Error("Bank write in progress or interrupted. Retry or use bank recover.");
    }
  }
  checkSnapshot();
  const bank = readSnapshot(dir);
  checkSnapshot();
  return bank;
}

/** For the transaction owner while readers are excluded. */
export function readSnapshot(dir: string) {
  requireV3(dir);
  const files = markdownFiles(dir);
  const entities = files.map(file => {
    const entity = parseEntityFile(readFileSync(join(dir, file), "utf8"), file);
    if (entityPath(entity) !== file) throw new Error(`${file}: id/kind: expected ${entityPath(entity)}`);
    return entity;
  });
  if (!files.includes("person.md")) throw new Error("person.md: missing required Person");
  const path = join(dir, retiredFile);
  const retired = new Set(existsSync(path) ? z.array(z.string()).parse(JSON.parse(readFileSync(path, "utf8"))) : []);
  for (const entity of entities) {
    for (const key of [entity.frontmatter.id, ...entryIds(entity)]) {
      if (retired.has(key)) throw new Error(`Retired ID or key: ${key}`);
    }
  }
  return { dir, entities, retired, knowledge: indexValidated(entities) };
}
