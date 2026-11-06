/** Record kinds in today's bank (format v1, Career Tracker's bank/). */
export const RECORD_KINDS = [
  "Claim",
  "Story",
  "Role",
  "Guardrail",
  "Positioning",
  "Backlog",
  "Situation",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** Claim status values the Python validator allows. */
export const CLAIM_STATUSES = ["user-confirmed", "imported", "unresolved", "rejected/deprecated"] as const;
/** Statuses a CV, letter or gap match may use. */
export const ELIGIBLE_STATUSES = ["user-confirmed", "imported"] as const;
export const ATTRIBUTIONS = ["sole", "drove", "major_contributor", "contributor", "team", "correlation_only"] as const;
export const VISIBILITIES = ["public_cv", "application_only", "interview_only", "private"] as const;
export const CORE_ROLE_TAGS = ["staff_tl", "solution_architecture", "unity_game", "ai_dx", "em_track"] as const;
export const BACKLOG_STATUSES = ["open", "answered", "promoted", "wont_fix"] as const;

/** Import tag that marks Claims taken from the ChatGPT-interview archive. */
export const IMPORT_TAG = "source: chatgpt-interviews-2026";

/** Where the confirmed notes live, relative to the bank folder. */
export const NOTES_PATH = "archive/sources/User_Confirmed_Notes.md";
