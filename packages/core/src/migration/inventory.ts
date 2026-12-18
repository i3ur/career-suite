import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkBank } from "../bank-v2/check.ts";
import { readBankV2 } from "../bank-v2/read.ts";
import { splitFrontmatter } from "../bank-v2/file.ts";
import { digest, fingerprint, hash, inventory } from "../bank-v3/transaction.ts";
import { sortedMaps } from "../bank-v3/confirmation.ts";
import { rejectMixedV2 } from "../versioned-bank.ts";

export const encode = (value: unknown) => JSON.stringify(sortedMaps(value));
export const checksum = (value: unknown) => hash(encode(value));

export type Input = {
  key: string; file: string; kind: string; owner: string; field: string; value: unknown;
  digest: string; reference?: string; visibility?: string;
};

export function scan(dir: string) {
  const tree = inventory(dir);
  const version = digest(tree);
  const files = [...tree].filter(([, entry]) => entry.hash).map(([file]) => file).sort();
  const errors: string[] = [];
  if (files.some(file => /(^|\/)(\.git|\.env(?:\..*)?|credentials(?:\..*)?|[^/]+\.(pem|key))(\/|$)/i.test(file)))
    errors.push("Remove credential files or nested repositories before taking a snapshot");
  const warnings: string[] = [];
  const inputs: Input[] = [];
  const bank = readBankV2(dir, { allowAnyFormat: true });
  const entities = new Map(bank.entities.map(e => [e.file, e]));
  // The v2 checker probes source paths. Don't let malformed paths escape this root.
  const unsafe = bank.entities.some(e => [e.fields.sources].flat().some(path =>
    typeof path === "string" && (path.split("/").includes("..") || path.includes("\\"))));
  if (unsafe) errors.push("Unsafe source path");
  else {
    try {
      rejectMixedV2(dir);
      for (const issue of checkBank(dir, { strict: true }).issues)
        (issue.level === "error" ? errors : warnings).push(issue.file + ": " + issue.message);
    } catch (e) { errors.push((e as Error).message); }
  }
  for (const file of files) {
    const entity = entities.get(file);
    const settings = file === "bank.md" && bank.settings;
    const owner = entity?.id ?? file;
    const kind = entity?.kind ?? (settings ? "settings" : file.startsWith("sources/") ? "attachment"
      : file.startsWith("review/") ? "pending" : "unknown");
    const visibility = entity?.fields.visibility;
    const add = (field: string, value: unknown, reference?: string) => {
      const key = owner + "#" + field;
      inputs.push({ key, file, kind, owner, field, value, digest: tree.get(file)!.hash!, reference,
        visibility: typeof visibility === "string" ? visibility : undefined });
    };
    if (!entity && !settings) { add("file", tree.get(file)!.hash); continue; }
    const fields = entity?.fields ?? (settings && settings.fields);
    for (const [field, value] of Object.entries(fields || {})) {
      const ref = ["links", "stack", "role", "supersedes", "sources", "evidence"].includes(field);
      if (value && typeof value === "object" && Object.keys(value).length) {
        for (const [part, item] of Object.entries(value)) add(field + "." + part, item, ref ? String(item) : undefined);
      } else add(field, value, ref && typeof value === "string" ? value : undefined);
    }
    const body = entity?.body ?? splitFrontmatter(readFileSync(join(dir, file), "utf8")).body;
    if (body || !inputs.some(i => i.file === file)) add("body", body);
  }
  if (new Set(inputs.map(i => i.key)).size !== inputs.length) errors.push("Ambiguous input keys");
  if (fingerprint(dir) !== version) throw new Error("Input changed during inventory");
  const imported = inputs.filter(i => i.reference?.startsWith("source: ")).map(i => i.key);
  return { version, entries: Object.fromEntries(tree), files, inputs, imported, errors, warnings };
}
export type Scan = ReturnType<typeof scan>;

export function requireValid(report: Scan) {
  if (report.errors.length) throw new Error("Strict v2 validation failed: " + report.errors.join(", "));
}
