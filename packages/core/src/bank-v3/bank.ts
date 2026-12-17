import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { detectBankFormat } from "../bank-format.ts";
import { entityPath, parseEntityFile, serializeEntity } from "./file.ts";
import { FORMAT, type Entity } from "./schemas.ts";
import { createKnowledge } from "./knowledge.ts";

function requireV3(dir: string) {
  if (detectBankFormat(dir) !== FORMAT) throw new Error(`bank.md: format: expected ${FORMAT}`);
}

export function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
    .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter(file => file !== "bank.md").sort();
}

export function readBankV3(bankDir: string) {
  const dir = resolve(bankDir);
  requireV3(dir);
  const files = markdownFiles(dir);
  const entities = files.map(file => {
    const entity = parseEntityFile(readFileSync(join(dir, file), "utf8"), file);
    if (entityPath(entity) !== file) throw new Error(`${file}: id/kind: expected ${entityPath(entity)}`);
    return entity;
  });
  if (!files.includes("person.md")) throw new Error("person.md: missing required Person");
  return { dir, entities, knowledge: createKnowledge(entities) };
}

/** Write an already stamped file. Never issue or refresh a confirmation here. */
export function writeEntity(dir: string, entity: Entity): string {
  requireV3(dir);
  const text = serializeEntity(entity);
  const file = entityPath(entity);
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return file;
}
