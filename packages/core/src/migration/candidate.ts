import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataFolder } from "../data-folder.ts";
import { readBankV3 } from "../bank-v3/bank.ts";
import { prepare } from "../bank-v3/proposal.ts";
import { entityPath, serializeChecked } from "../bank-v3/file.ts";
import { FORMAT } from "../bank-v3/schemas.ts";
import { digest, fingerprint, hash, inventory } from "../bank-v3/transaction.ts";
import { checksum, encode } from "./inventory.ts";
import { regular } from "./workspace.ts";
import type { Preview } from "./plan.ts";

function output(source: string, preview: Preview) {
  const files = new Map<string, Buffer>();
  files.set("bank.md", Buffer.from("---\nformat: " + FORMAT + "\n---\n"));
  const queue: string[] = [];
  for (const { op, date, original } of preview.ready) {
    if (op.action === "queue") queue.push(op.detail!);
    if (op.action !== "record") continue;
    const entity = prepare(op.record, undefined, date!);
    files.set(entityPath(entity), Buffer.from(serializeChecked(entity)));
    if (op.origin === "attachment" || op.origin === "original") {
      const bytes = readFileSync(join(source, original[0]!.file));
      if (hash(bytes) !== original[0]!.digest) throw new Error("Attachment changed");
      files.set(String(op.record.frontmatter.locator), bytes);
    }
  }
  if (!files.has("person.md")) throw new Error("Waiting for confirmed Person and supporting Sources");
  return { files, queue: encode({ questions: queue }) + "\n" };
}

export function locations(root: string, generation: string) {
  if (!/^[a-f0-9-]{36}$/.test(generation)) throw new Error("Invalid generation");
  return { bank: dataFolder(join(root, generation)).bank, queue: join(root, "review-" + generation + ".json") };
}

export function build(root: string, generation: string, source: string, preview: Preview, guard: () => void) {
  const { files, queue } = output(source, preview);
  const paths = locations(root, generation);
  guard();
  mkdirSync(dirname(paths.bank), { mode: 0o700 });
  for (const [file, bytes] of files) {
    const path = join(paths.bank, file);
    guard();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    guard();
    writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
  }
  guard();
  writeFileSync(paths.queue, queue, { flag: "wx", mode: 0o600 });
  return inspect(root, generation, source, preview);
}

export function inspect(root: string, generation: string, source: string, preview: Preview) {
  const { bank, queue } = locations(root, generation);
  if (!lstatSync(dirname(bank)).isDirectory()) throw new Error("Invalid generation directory");
  const expected = output(source, preview);
  const tree = inventory(bank);
  const actual = [...tree].filter(([, entry]) => entry.hash);
  if (actual.length !== expected.files.size || actual.some(([file, entry]) => {
    const bytes = expected.files.get(file);
    return !bytes || hash(bytes) !== entry.hash;
  })) throw new Error("Candidate differs from reviewed content");
  if (regular(queue) !== expected.queue) throw new Error("Review queue changed");
  const checked = readBankV3(bank);
  for (const entity of checked.entities) {
    const id = entity.frontmatter.id;
    checked.knowledge.cite({ id });
    if (entity.frontmatter.kind === "skill") checked.knowledge.skillUsage(id);
  }
  if (fingerprint(bank) !== digest(tree)) throw new Error("Candidate changed during verification");
  return { generation, bank, queue, records: checked.entities.length, digest: digest(tree),
    queueDigest: hash(expected.queue), review: checksum(preview.ready.map(p => [p.token, p.date])) };
}
export type Candidate = ReturnType<typeof inspect>;
