import { KINDS, type Kind } from "./kinds.ts";
import type { BankV2 } from "./read.ts";

/** What `bank stats` prints: entity counts by kind, and the read issues. */
export type BankStats = { dir: string; format?: string; entities: number; byKind: Record<Kind, number>; issues: number };

export function bankStats(bank: BankV2): BankStats {
  const byKind = Object.fromEntries(KINDS.map((kind) => [kind, bank.ofKind(kind).length])) as Record<Kind, number>;
  return { dir: bank.dir, format: bank.settings?.format, entities: bank.entities.length, byKind, issues: bank.issues.length };
}

/** What `bank show <ID>` prints: one entity as it is in its file, or undefined. */
export type ShownEntity = { id: string; kind: string; file: string; fields: Record<string, unknown>; body: string };

export function showEntity(bank: BankV2, id: string): ShownEntity | undefined {
  const entity = bank.get(id);
  return entity && { id: entity.id, kind: entity.kind, file: entity.file, fields: entity.fields, body: entity.body };
}
