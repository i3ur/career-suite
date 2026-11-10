/**
 * Bank v2 (format `evidence-bank/2`): one Markdown file per entity, YAML
 * frontmatter for the fields, Markdown body for free text. The folder an
 * entity sits in is its status: entity folders hold confirmed entities only,
 * proposals and open questions wait under review/.
 */

/** The format this code reads and writes. `bank.md` carries it. */
export const FORMAT = "evidence-bank/2";
export const SUPPORTED_FORMATS: readonly string[] = [FORMAT];

export const KINDS = ["claim", "role", "project", "story", "situation", "note", "question", "log"] as const;
export type Kind = (typeof KINDS)[number];

export interface KindInfo {
  /** Folder under the bank root, `/`-separated. */
  folder: string;
  idPattern: RegExp;
  /** Fields in the order the writer puts them. `id` and `kind` come first on every kind. */
  fieldOrder: readonly string[];
  /** Whether the Markdown body carries meaning for this kind. */
  hasBody: boolean;
}

const UPPER_ID = "[A-Z0-9]+(-[A-Z0-9]+)*";

export const KIND_INFO: Record<Kind, KindInfo> = {
  claim: {
    folder: "claims",
    idPattern: new RegExp(`^CLM-[A-Z0-9]+(-[A-Z0-9]+)+$`),
    fieldOrder: [
      "type",
      "statement",
      "wording",
      "level",
      "visibility",
      "role_tags",
      "links",
      "evidence",
      "sources",
      "as_of",
      "review_after",
      "checked",
    ],
    hasBody: false,
  },
  role: {
    folder: "roles",
    idPattern: /^ROLE-[A-Z0-9]+-[0-9]{4}$/,
    fieldOrder: ["employer", "title", "start", "end", "location", "cv_note", "links", "sources", "checked"],
    hasBody: false,
  },
  project: {
    folder: "projects",
    idPattern: new RegExp(`^PROJ-${UPPER_ID}$`),
    fieldOrder: ["name", "role", "personal", "when", "stack", "outcome", "links", "sources", "checked"],
    hasBody: true,
  },
  story: {
    folder: "stories",
    idPattern: new RegExp(`^STORY-[A-Z0-9]+(-[A-Z0-9]+)+$`),
    fieldOrder: ["summary", "competency_tags", "visibility", "links", "sources", "checked"],
    hasBody: true,
  },
  situation: {
    folder: "situation",
    idPattern: new RegExp(`^SIT-${UPPER_ID}$`),
    fieldOrder: ["facts", "wording", "visibility", "links", "evidence", "as_of", "review_after", "checked"],
    hasBody: false,
  },
  note: {
    folder: "notes",
    idPattern: /^UCN-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/,
    fieldOrder: ["date", "title", "source", "supersedes"],
    hasBody: true,
  },
  question: {
    folder: "review/questions",
    idPattern: new RegExp(`^Q-${UPPER_ID}$`),
    fieldOrder: ["target_role", "missing_competency", "question", "priority", "links"],
    hasBody: true,
  },
  log: {
    folder: "log",
    idPattern: /^LOG-\d{4}-\d{2}-\d{2}(-[a-z0-9]+)*$/,
    fieldOrder: ["date", "links"],
    hasBody: true,
  },
};

/** The kind an id belongs to, from its prefix, or undefined. */
export function kindOfId(id: string): Kind | undefined {
  return KINDS.find((kind) => KIND_INFO[kind].idPattern.test(id));
}

export const CLAIM_TYPES = ["experience", "skill", "profile", "application"] as const;
export const VISIBILITIES = ["public_cv", "application_only", "interview_only", "private"] as const;
/** Visibilities whose Claims print, so they need at least one wording. */
export const PRINTED_VISIBILITIES = ["public_cv", "application_only"] as const;
export const CORE_ROLE_TAGS = ["staff_tl", "solution_architecture", "unity_game", "ai_dx", "em_track"] as const;
/** Skill levels, lowest first. Defined by what was done, see the Evidence Bank format doc. */
export const SKILL_LEVELS = ["learning", "working", "strong", "expert"] as const;
export const NOTE_SOURCES = ["cv", "story", "gap", "manual", "conversation"] as const;
export const PRIORITIES = ["high", "medium", "low"] as const;

/** Evidence that is not a note: facts imported from the old ChatGPT interviews, confirmed on first use. */
export const IMPORT_TAG_RE = /^source: [a-z0-9-]+$/;
export const IMPORT_TAG = "source: chatgpt-interviews-2026";

/** The settings file at the bank root. */
export const BANK_FILE = "bank.md";
/** Uploaded CVs and raw stories that entities cite in `sources`. */
export const SOURCES_FOLDER = "sources";
/** Months after `checked` before an entity comes up for re-confirmation, unless bank.md says otherwise. */
export const DEFAULT_STALE_AFTER_MONTHS = 12;
