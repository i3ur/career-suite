import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { serializeEntity } from "./file.ts";
import { requireV2 } from "../versioned-bank.ts";
import { toClaim } from "./read.ts";
import { approvalHash } from "./wording.ts";

export interface ApproveResult {
  /** Claims whose stamp was written. */
  approved: string[];
  /** Claims whose stamp was already current. */
  unchanged: string[];
  /** Ids that could not be approved, with the reason. */
  refused: { id: string; reason: string }[];
}

/**
 * Writes the approval stamp on Claims: the given ids, or with `all` every
 * Claim that has wordings. Only the `approved` field changes; the file is
 * written in canonical form.
 */
export function approveClaims(bankDir: string, target: { ids: string[] } | { all: true }): ApproveResult {
  const bank = requireV2(bankDir);
  const result: ApproveResult = { approved: [], unchanged: [], refused: [] };
  const entities =
    "all" in target
      ? bank.entities.filter((entity) => entity.kind === "claim" && Array.isArray(entity.fields.wording))
      : target.ids.map((id) => bank.get(id) ?? id);
  for (const entity of entities) {
    if (typeof entity === "string") {
      result.refused.push({ id: entity, reason: "not found" });
      continue;
    }
    if (entity.kind !== "claim") {
      result.refused.push({ id: entity.id, reason: `a ${entity.kind}, not a Claim` });
      continue;
    }
    const claim = toClaim(entity);
    const wordings = Array.isArray(claim.wording) ? claim.wording : [];
    if (wordings.length === 0) {
      result.refused.push({ id: entity.id, reason: "has no wordings to approve" });
      continue;
    }
    const stamp = approvalHash(claim.statement ?? "", wordings);
    if (entity.fields.approved === stamp) {
      result.unchanged.push(entity.id);
      continue;
    }
    writeFileSync(join(bank.dir, entity.file), serializeEntity({ ...entity, fields: { ...entity.fields, approved: stamp } }));
    result.approved.push(entity.id);
  }
  return result;
}
