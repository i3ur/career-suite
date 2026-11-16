import { z } from "zod";

/**
 * The Bank v2 contract, one Zod schema per kind. This file is the source:
 * the TypeScript types come from it (z.infer), and `npm run schemas` writes
 * the JSON Schema files in packages/core/schemas/ for other languages
 * (Career Tracker's Python tools). Every YAML scalar is read as text, so
 * every leaf here is a string.
 */

const text = z.string().regex(/\S/, "must not be blank");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date YYYY-MM-DD");
const partialDate = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "must be YYYY, YYYY-MM or YYYY-MM-DD");
const boolString = z.enum(["true", "false"]);
const tag = z.string().regex(/^[a-z0-9_]+$/, "must be lowercase letters, digits and _");
const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .refine((items) => new Set(items).size === items.length, "must not repeat an item")
    .meta({ uniqueItems: true });

export const ID_PATTERNS = {
  claim: /^CLM-[A-Z0-9]+(-[A-Z0-9]+)+$/,
  role: /^ROLE-[A-Z0-9]+-[0-9]{4}$/,
  project: /^PROJ-[A-Z0-9]+(-[A-Z0-9]+)*$/,
  story: /^STORY-[A-Z0-9]+(-[A-Z0-9]+)+$/,
  situation: /^SIT-[A-Z0-9]+(-[A-Z0-9]+)*$/,
  note: /^UCN-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/,
  question: /^Q-[A-Z0-9]+(-[A-Z0-9]+)*$/,
  log: /^LOG-\d{4}-\d{2}-\d{2}(-[a-z0-9]+)*$/,
  positioning: /^POS-[A-Z0-9]+(-[A-Z0-9]+)*$/,
} as const;

const idOf = (kind: keyof typeof ID_PATTERNS) => z.string().regex(ID_PATTERNS[kind], `must be a ${kind} id`);
const entityId = z
  .string()
  .regex(/^(CLM|ROLE|PROJ|STORY|SIT|Q|LOG)-[A-Z0-9]+(-[A-Z0-9]+)*$|^UCN-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/, "must be an entity id");
const ids = unique(entityId);
const noteId = idOf("note");
const evidence = unique(z.union([noteId, z.string().regex(/^source: [a-z0-9-]+$/)])).min(1);
const sources = unique(z.string().regex(/^sources\/[^\s/][^/]*(\/[^/]+)*$/, "must be a path under sources/"));
const wording = unique(text).min(1);

export const VISIBILITY = z.enum(["public_cv", "application_only", "interview_only", "private"]);
export const CLAIM_TYPE = z.enum(["experience", "skill", "profile", "application"]);
export const SKILL_LEVEL = z.enum(["learning", "working", "strong", "expert"]);

export const claimSchema = z
  .strictObject({
    id: idOf("claim"),
    kind: z.literal("claim"),
    type: CLAIM_TYPE.describe("What the fact is about"),
    statement: text.describe("The distilled fact, for checking and plain fact lists. Never printed"),
    wording: wording.optional().describe("Accepted shapes the fact may print in, on a CV or in a letter"),
    approved: z
      .string()
      .regex(/^[0-9a-f]{12}$/, "must be 12 hex characters; `bank approve` writes it")
      .optional()
      .describe("Approval stamp: a hash of the statement and wordings when you approved them. Written by `bank approve`"),
    level: SKILL_LEVEL.optional().describe("Skill Claims only: shown through layout and verbs, never as a label"),
    visibility: VISIBILITY,
    role_tags: unique(tag).min(1),
    links: ids.optional(),
    evidence,
    sources: sources.optional(),
    as_of: date.optional(),
    review_after: date.optional(),
    checked: date.optional(),
  })
  .describe("Claim: one fact about you, the unit every CV line, letter line and gap match cites");

export const roleSchema = z
  .strictObject({
    id: idOf("role"),
    kind: z.literal("role"),
    employer: text,
    title: text.describe("Title on the contract"),
    start: partialDate,
    end: z.union([partialDate, z.literal("present")]),
    location: text.optional(),
    cv_note: text.optional().describe("Short instruction for CVs, such as compress unless relevant"),
    links: ids.optional(),
    sources: sources.optional(),
    checked: date.optional(),
  })
  .describe("Role: one job. Claims, Projects and Stories link to it; the reverse links are computed");

export const projectSchema = z
  .strictObject({
    id: idOf("project"),
    kind: z.literal("project"),
    name: text,
    role: idOf("role").optional(),
    personal: boolString.optional(),
    when: z
      .string()
      .regex(/^\d{4}(-\d{2})?(\/(\d{4}(-\d{2})?|present))?$/, "must be YYYY[-MM][/YYYY[-MM]|/present]")
      .optional(),
    stack: ids.optional().describe("Skill Claims the project used"),
    outcome: text.optional(),
    links: ids.optional(),
    sources: sources.optional(),
    checked: date.optional(),
  })
  .describe("Project: a product or project, at a job or personal. Claims about it link to it");

export const storySchema = z
  .strictObject({
    id: idOf("story"),
    kind: z.literal("story"),
    summary: text,
    competency_tags: unique(tag).optional(),
    visibility: VISIBILITY,
    links: ids.optional(),
    sources: sources.optional(),
    checked: date.optional(),
  })
  .describe("Story: a STAR narrative for interviews; the body holds the text");

export const situationSchema = z
  .strictObject({
    id: idOf("situation"),
    kind: z.literal("situation"),
    facts: z.record(z.string(), text).optional().describe("Facts that change over time: employer, notice, location"),
    wording: wording.optional(),
    visibility: VISIBILITY,
    links: ids.optional(),
    evidence,
    as_of: date,
    review_after: date.optional(),
    checked: date.optional(),
  })
  .describe("Situation: the current job-search situation");

export const noteSchema = z
  .strictObject({
    id: noteId,
    kind: z.literal("note"),
    date,
    title: text,
    source: z.enum(["cv", "story", "gap", "manual", "conversation"]).optional(),
    supersedes: noteId.optional(),
  })
  .describe("Confirmed note: the record of one review; the body holds the confirmed words");

export const questionSchema = z
  .strictObject({
    id: idOf("question"),
    kind: z.literal("question"),
    target_role: text.optional(),
    missing_competency: text,
    question: text,
    priority: z.enum(["high", "medium", "low"]).optional(),
    links: ids.optional(),
  })
  .describe("Entities Review question: a missing fact to ask you about, in review/questions/ until answered");

export const logSchema = z
  .strictObject({
    id: idOf("log"),
    kind: z.literal("log"),
    date,
    links: ids.optional(),
  })
  .describe("Log entry: a dated work-diary entry; the agent proposes entities from it through Entities Review");

export const bankSchema = z
  .strictObject({
    format: z.string().regex(/^evidence-bank\/\d+$/),
    stale_after_months: z.string().regex(/^[1-9]\d*$/).optional(),
  })
  .describe("bank.md settings");

export const positioningSchema = z
  .strictObject({
    id: idOf("positioning"),
    kind: z.literal("positioning"),
    intent: text,
    default: boolString.optional(),
    archetype: text.optional(),
    headline: text.optional(),
    descriptor: text.optional(),
    headline_levels: text.optional(),
    headline_rule: text.optional(),
    headline_variants: text.optional(),
    lead: text.optional(),
    skill_labels: text.optional(),
    summary_sentence: z.array(text).optional().describe("Summary sentences learned from accepted CVs: `CLM-A, CLM-B | sentence`"),
    prioritize: z.array(text).optional().describe("Groups of ids, one comma-separated line each"),
    compress: z.array(text).optional(),
    links: z.array(z.string()).optional(),
  })
  .describe("CV positioning profile: lives with CV and Letters (cv-letters/positioning/), not in the Bank, until step 1.3");

export const SCHEMAS = {
  bank: bankSchema,
  claim: claimSchema,
  log: logSchema,
  note: noteSchema,
  positioning: positioningSchema,
  project: projectSchema,
  question: questionSchema,
  role: roleSchema,
  situation: situationSchema,
  story: storySchema,
} as const;
export type SchemaName = keyof typeof SCHEMAS;

export type ClaimData = z.infer<typeof claimSchema>;
export type RoleData = z.infer<typeof roleSchema>;
export type ProjectData = z.infer<typeof projectSchema>;
export type StoryData = z.infer<typeof storySchema>;
export type SituationData = z.infer<typeof situationSchema>;
export type NoteData = z.infer<typeof noteSchema>;
export type QuestionData = z.infer<typeof questionSchema>;
export type LogData = z.infer<typeof logSchema>;
export type BankData = z.infer<typeof bankSchema>;
export type PositioningData = z.infer<typeof positioningSchema>;

/** The JSON Schema for one kind, as written to packages/core/schemas/<name>.schema.json. */
export function jsonSchema(name: SchemaName): Record<string, unknown> {
  return {
    $id: `${name}.schema.json`,
    ...z.toJSONSchema(SCHEMAS[name], { target: "draft-2020-12", io: "input" }),
  };
}
