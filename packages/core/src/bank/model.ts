import type { BankRecord } from "./parse.ts";
import { commaTokens, fieldValues, firstField } from "./parse.ts";

/**
 * Typed views of today's records. Values are read as written: checking them
 * against the allowed lists is validation (roadmap step 0.4), not reading.
 * Every view keeps its source record for fields not listed here.
 */
interface View {
  id: string;
  record: BankRecord;
}

const optional = (record: BankRecord, name: string): string | undefined => firstField(record, name) || undefined;

export interface Claim extends View {
  statement: string;
  approvedWording?: string;
  status: string;
  evidence: string[];
  attribution: string;
  visibility: string;
  roleTags: string[];
  links: string[];
  guardrails: string[];
  hedges: string[];
  asOf?: string;
  reviewAfter?: string;
  supersededBy: string[];
  derived?: string;
}

export function toClaim(record: BankRecord): Claim {
  return {
    id: record.id,
    record,
    statement: firstField(record, "statement"),
    approvedWording: optional(record, "approved_wording"),
    status: firstField(record, "status"),
    evidence: fieldValues(record, "evidence"),
    attribution: firstField(record, "attribution"),
    visibility: firstField(record, "visibility"),
    roleTags: commaTokens(record, "role_tags"),
    links: commaTokens(record, "links"),
    guardrails: fieldValues(record, "guardrails"),
    hedges: commaTokens(record, "hedges"),
    asOf: optional(record, "as_of"),
    reviewAfter: optional(record, "review_after"),
    supersededBy: commaTokens(record, "superseded_by"),
    derived: optional(record, "derived"),
  };
}

export interface Role extends View {
  employer: string;
  officialTitle: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD. */
  start: string;
  /** YYYY, YYYY-MM, YYYY-MM-DD or "present". */
  end: string;
  links: string[];
  /** Free text under the heading, such as stint notes. */
  body: string;
}

export function toRole(record: BankRecord): Role {
  return {
    id: record.id,
    record,
    employer: firstField(record, "employer"),
    officialTitle: firstField(record, "official_title"),
    start: firstField(record, "start"),
    end: firstField(record, "end"),
    links: commaTokens(record, "links"),
    body: record.body,
  };
}

export interface Story extends View {
  summary: string;
  competencyTags: string[];
  visibility: string;
  links: string[];
  /** The STAR narrative. */
  body: string;
}

export function toStory(record: BankRecord): Story {
  return {
    id: record.id,
    record,
    summary: firstField(record, "summary"),
    competencyTags: commaTokens(record, "competency_tags"),
    visibility: firstField(record, "visibility"),
    links: commaTokens(record, "links"),
    body: record.body,
  };
}

export interface Guardrail extends View {
  statement: string;
  /** "global" or a Claim id. */
  scope: string;
  links: string[];
  supersededBy: string[];
}

export function toGuardrail(record: BankRecord): Guardrail {
  return {
    id: record.id,
    record,
    statement: firstField(record, "statement"),
    scope: firstField(record, "scope"),
    links: commaTokens(record, "links"),
    supersededBy: commaTokens(record, "superseded_by"),
  };
}

export interface Positioning extends View {
  intent: string;
  isDefault: boolean;
  archetype?: string;
  headline?: string;
  prioritize: string[];
  compress: string[];
  links: string[];
}

export function toPositioning(record: BankRecord): Positioning {
  return {
    id: record.id,
    record,
    intent: firstField(record, "intent"),
    isDefault: firstField(record, "default").toLowerCase() === "true",
    archetype: optional(record, "archetype"),
    headline: optional(record, "headline"),
    prioritize: commaTokens(record, "prioritize"),
    compress: commaTokens(record, "compress"),
    links: commaTokens(record, "links"),
  };
}

export interface BacklogItem extends View {
  targetRole: string;
  missingCompetency: string;
  suggestedQuestion: string;
  priority: string;
  status: string;
  promotedClaim?: string;
  links: string[];
}

export function toBacklogItem(record: BankRecord): BacklogItem {
  return {
    id: record.id,
    record,
    targetRole: firstField(record, "target_role"),
    missingCompetency: firstField(record, "missing_competency"),
    suggestedQuestion: firstField(record, "suggested_question"),
    priority: firstField(record, "priority"),
    status: firstField(record, "status"),
    promotedClaim: optional(record, "promoted_claim"),
    links: commaTokens(record, "links"),
  };
}

/** The Situation record (SIT-CURRENT): facts about the job search that change over time. */
export interface Situation extends View {
  asOf: string;
  reviewAfter: string;
  visibility: string;
  evidence: string[];
  links: string[];
  /** Every field as its first value, e.g. employer, notice, location. */
  values: Record<string, string>;
}

export function toSituation(record: BankRecord): Situation {
  return {
    id: record.id,
    record,
    asOf: firstField(record, "as_of"),
    reviewAfter: firstField(record, "review_after"),
    visibility: firstField(record, "visibility"),
    evidence: fieldValues(record, "evidence"),
    links: commaTokens(record, "links"),
    values: Object.fromEntries(Object.entries(record.fields).map(([name, values]) => [name, values[0] ?? ""])),
  };
}
