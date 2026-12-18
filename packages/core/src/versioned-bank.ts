import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { detectBankFormat } from "./bank-format.ts";
import { FORMAT as V2 } from "./bank-v2/kinds.ts";
import { BankFormatError, readBankV2 } from "./bank-v2/read.ts";
import { markdownFiles, readBankV3 } from "./bank-v3/bank.ts";
import { parseMarkdown } from "./bank-v3/file.ts";
import { folders } from "./bank-v3/schemas.ts";
import { resolveBankDir } from "./data-root.ts";

// V2 ignores other folders and accepts raw Markdown in sources/. Check for
// v3 files before that reader can silently skip them or flatten shared kinds.
export function rejectMixedV2(dir: string) {
  const exclusive = Object.values(folders).filter(folder => folder && !["roles", "projects", "sources"].includes(folder));
  for (const file of markdownFiles(dir)) {
    const mixed = () => new BankFormatError(`${file}: mixed bank formats, expected ${V2}`);
    if (file === "person.md" || exclusive.some(folder => file.startsWith(folder + "/"))) throw mixed();
    const text = readFileSync(join(dir, file), "utf8");
    if (!text.startsWith("---")) continue;
    let fields;
    try {
      fields = parseMarkdown(text).frontmatter;
    } catch {
      // Raw v2 attachments need no front matter. The v2 reader reports malformed entities.
      continue;
    }
    if (file.startsWith("sources/") && fields.kind !== "source") continue;
    if ("confirmation_hash" in fields || "confirmed_sources" in fields) throw mixed();
  }
}

export function requireV2(dir = resolveBankDir()) {
  const selected = readVersionedBank(dir);
  if (selected.format !== V2) throw new BankFormatError("This operation requires v2. V3 CV workflows are unavailable until I6.");
  return selected.bank;
}

export function readVersionedBank(dir = resolveBankDir()) {
  if (!existsSync(dir)) throw new BankFormatError("bank folder not found. Complete initial intake first.");
  if (existsSync(dir + ".lock")) throw new BankFormatError("Bank locked. Retry or use bank recover.");
  const generation = statSync(dir, { bigint: true }).ino;
  const format = detectBankFormat(dir);
  if (format === V2) {
    rejectMixedV2(dir);
    const bank = readBankV2(dir);
    if (statSync(dir, { bigint: true }).ino !== generation || existsSync(dir + ".lock") || detectBankFormat(dir) !== format)
      throw new BankFormatError("Bank changed during read. Retry.");
    return { format, bank } as const;
  }
  return { format, bank: readBankV3(dir) } as const;
}
