import { readFileSync } from "node:fs";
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

export function readVersionedBank(dir = resolveBankDir()) {
  const format = detectBankFormat(dir);
  if (format === V2) {
    rejectMixedV2(dir);
    return { format, bank: readBankV2(dir) } as const;
  }
  return { format, bank: readBankV3(dir) } as const;
}
