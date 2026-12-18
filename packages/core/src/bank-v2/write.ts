import { detectBankFormat } from "../bank-format.ts";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { serializeEntity, type EntityFile } from "./file.ts";
import { BANK_FILE, DEFAULT_STALE_AFTER_MONTHS, FORMAT, KIND_INFO, KINDS, type Kind } from "./kinds.ts";

/** Where an entity lives, relative to the bank root: its kind's folder and `<id>.md`. */
export function entityPath(entity: { id: string; kind: string }): string {
  if (!(KINDS as readonly string[]).includes(entity.kind)) throw new Error(`unknown kind ${entity.kind} for ${entity.id}`);
  return `${KIND_INFO[entity.kind as Kind].folder}/${entity.id}.md`;
}

/** Writes one entity in canonical form and returns its path relative to the bank root. */
export function writeEntity(bankDir: string, entity: EntityFile): string {
  checkDestination(bankDir);
  const file = entityPath(entity);
  const path = join(bankDir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeEntity(entity));
  return file;
}

/** The README text under bank.md's frontmatter. */
const BANK_README = `# Evidence Bank

Format ${FORMAT}. One file per entity; YAML frontmatter holds the fields, the body holds free text.
The folder is the status: entity folders hold confirmed entities only, review/ holds what waits for you.

| Folder | Holds |
| --- | --- |
| claims/ | Claims: one fact each, with the wordings it may print in |
| roles/ | Jobs |
| projects/ | Products and projects, at a job or personal |
| stories/ | STAR stories for interviews |
| situation/ | The current job-search situation |
| notes/ | Confirmed notes: the record of each review |
| log/ | Dated work-diary entries |
| review/questions/ | Missing facts to ask you about |
| sources/ | Uploaded CVs and raw stories that entities cite |

Check it with \`npm run bank -- check\` in career-suite. The JSON Schemas live in career-suite/packages/core/schemas/.`;

/** Writes bank.md with the format version and settings. */
export function writeBankFile(bankDir: string, settings: { staleAfterMonths?: number } = {}): void {
  checkDestination(bankDir);
  mkdirSync(bankDir, { recursive: true });
  const months = settings.staleAfterMonths ?? DEFAULT_STALE_AFTER_MONTHS;
  writeFileSync(join(bankDir, BANK_FILE), `---\nformat: ${FORMAT}\nstale_after_months: ${months}\n---\n\n${BANK_README}\n`);
}

function checkDestination(dir: string) {
  if (existsSync(dir + ".lock") || (existsSync(join(dir, BANK_FILE)) && detectBankFormat(dir) !== FORMAT))
    throw new Error("Cannot write v2 records to a locked or differently formatted bank");
}
