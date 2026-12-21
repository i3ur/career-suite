import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { z } from "zod";
import { parseEntityFile, serializeChecked } from "../bank-v3/file.ts";
import { indexValidated } from "../bank-v3/knowledge.ts";
import { prepare, unstamped } from "../bank-v3/proposal.ts";
import { fingerprint, hash } from "../bank-v3/transaction.ts";
import { checksum, encode, requireValid, scan } from "./inventory.ts";
import { preview, suggestions } from "./plan.ts";
import type { Paths } from "./workspace.ts";

// A private rehearsal has no selection manifest, approval state or activation path.
// Only the in-memory round trip uses the same temporary stamps as plan preview.
export function rehearse(p: Paths, from: string, input: unknown) {
  const request = z.strictObject({
    version: z.string(), plan: z.array(z.unknown()),
    privateConversations: z.array(z.string()).refine(ids => new Set(ids).size === ids.length, "Duplicate conversation ID").optional(),
  }).optional().parse(input);
  const source = realpathSync(from);
  if (p.root === source || p.root.startsWith(source + sep)) throw new Error("Workspace inside source");
  const original = scan(from);
  requireValid(original);
  if (request && original.version !== request.version) throw new Error("Plan does not match the source inventory");
  mkdirSync(p.root, { mode: 0o700 });
  cpSync(source, p.source, { recursive: true, verbatimSymlinks: true });
  const copy = scan(p.source);
  requireValid(copy);
  if (checksum(copy) !== checksum(original)) throw new Error("Copy differs from original");
  const save = (name: string, data: string | Buffer) => {
    const file = join(p.root, name);
    writeFileSync(file, data, { flag: "wx", mode: 0o600 });
    const bytes = readFileSync(file);
    if (hash(bytes) !== hash(data)) throw new Error("Write mismatch: " + name);
    return bytes;
  };
  if (!request) {
    const { plan, ...hints } = suggestions(copy);
    save("inventory.json", encode({ ...copy, ...hints }));
    save("plan.json", encode({ version: copy.version, plan }));
    if (fingerprint(source) !== copy.version) throw new Error("Source changed during inventory");
    return { workspace: p.root, version: copy.version, files: copy.files.length, inputs: copy.inputs.length };
  }
  const view = preview(copy, request.plan);
  // Extra evidence has no v2 inputs. List it separately from inventory coverage.
  const conversations = new Set(request.privateConversations);
  for (const { id, op } of view.review) {
    if (op.action !== "record" || op.origin !== "new-account") continue;
    const f = op.record.frontmatter;
    if (!conversations.delete(id) || f.kind !== "source" || f.type !== "conversation" || f.disclosure !== "private")
      throw new Error("Unsigned rehearsal requires original evidence or an explicitly listed private conversation");
  }
  if (conversations.size) throw new Error("Listed conversation missing from new accounts");
  mkdirSync(join(p.root, "attachments"), { mode: 0o700 });
  const attachments = new Set<string>();
  const create = view.review.flatMap(({ op, original }) => {
    if (op.action !== "record") return [];
    if (op.origin === "attachment" || op.origin === "original") {
      const file = original[0]!;
      const locator = String(op.record.frontmatter.locator);
      if (!attachments.has(locator)) {
        const bytes = readFileSync(join(p.source, file.file));
        if (hash(bytes) !== file.digest) throw new Error("Original document changed");
        save(locator, bytes);
        attachments.add(locator);
      }
    }
    return [op.record];
  });
  const proposal = save("proposal.json", encode({ create }));
  const records = (JSON.parse(proposal.toString()).create as typeof create).map(record => {
    const { id } = record.frontmatter;
    const markdown = serializeChecked(prepare(record, undefined, "2000-01-01"));
    const parsed = parseEntityFile(markdown, id);
    if (serializeChecked(parsed) !== markdown || checksum(unstamped(parsed)) !== checksum(record))
      throw new Error("Round trip changed " + id);
    return parsed;
  });
  const bank = indexValidated(records);
  for (const { frontmatter: f } of records) {
    bank.cite({ id: f.id });
    if (f.kind === "skill") bank.skillUsage(f.id);
  }
  const dispositions = view.review.filter(r => r.op.action !== "record").map(({ id, op }) => ({ id, ...op }));
  save("dispositions.json", encode(dispositions));
  save("inventory.json", encode(copy.inputs.map(i => ({ ...i, destinations: view.mappings[i.key] ?? [] }))));
  save("plan.json", encode(request));
  if (fingerprint(source) !== copy.version || fingerprint(p.source) !== copy.version)
    throw new Error("Source or copy changed during rehearsal");
  const report = { unsigned: true, workspace: p.root, version: copy.version, proposal: hash(proposal),
    privateConversations: request.privateConversations ?? [],
    files: copy.files.length, inputs: copy.inputs.length, records: records.length, attachments: attachments.size,
    warnings: copy.warnings, imported: copy.imported.length, unresolved: view.unresolved,
    completeCoverage: !view.unresolved.length };
  save("report.json", encode(report));
  return report;
}
