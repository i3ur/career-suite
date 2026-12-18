import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { detectBankFormat, readVersionedBank, v3 } from "@career/core";

function revisionOf(dir: string, fingerprint: string) {
  return createHash("sha256").update(JSON.stringify([resolve(dir), fingerprint])).digest("hex");
}

export function browse(dir: string) {
  if (detectBankFormat(dir) !== v3.FORMAT) return { records: undefined };
  const revision = v3.fingerprint(dir);
  const selected = readVersionedBank(dir);
  if (selected.format !== v3.FORMAT) return { records: undefined };
  const { entities, knowledge } = selected.bank;
  const records = entities.map(entity => {
    const { id, kind, confirmed_at } = entity.frontmatter;
    const group = kind === "source" ? "Sources" : v3.folders[kind].startsWith("claims/") ? "Claims" : "Context";
    const fields = v3.factPaths(entity).map(path => {
      const { value, disclosure, sources } = knowledge.cite({ id, path });
      return { path, value, disclosure, sources };
    });
    return { id, kind, group, confirmed_at, fields, draft: v3.unstamped(entity),
      incoming: knowledge.linksTo(id), outgoing: knowledge.linksFrom(id), context: knowledge.context(id),
      usage: kind === "skill" ? knowledge.skillUsage(id).map(({ id, path, context }) => ({ id, path, context })) : [] };
  });
  if (revision !== v3.fingerprint(dir)) throw new Error("Bank changed. Reload.");
  return { records, revision: revisionOf(dir, revision) };
}

export type BrowserData = ReturnType<typeof browse>;

export function maintainRecord(dir: string, body: Record<string, unknown>) {
  if (typeof body.id !== "string" || typeof body.revision !== "string") throw new Error("Missing record or revision.");
  const input = body.delete === true ? { delete: [body.id] } : { update: [body.record] };
  const preview = v3.previewProposal(dir, input);
  if (revisionOf(dir, preview.original) !== body.revision || preview.review[0]?.id !== body.id) throw new Error("Stale record. Reload before editing.");
  if (body.token === undefined) return preview;
  if (typeof body.token !== "string") throw new Error("Missing preview token");
  return v3.applyProposal(dir, input, body.token, body.confirmed === true);
}
