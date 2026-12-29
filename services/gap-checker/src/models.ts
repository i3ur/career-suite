// Models a report can run on, at medium effort (report.ts). Opus only: in the
// eval, Sonnet overstated the evidence more often (apps/gap-checker/README.md).
// Shared by the server and the page, so no server-only imports here.

export const MODELS = [{ id: "claude-opus-5-5", label: "Opus 5.5" }] as const;

export type ModelId = (typeof MODELS)[number]["id"];

export const DEFAULT_MODEL: ModelId = "claude-opus-5-5";

export function isModelId(value: unknown): value is ModelId {
  return MODELS.some((m) => m.id === value);
}

/** Claude models other apps may choose for their own structured calls (structured.ts). */
const CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;
export type ClaudeModel = (typeof CLAUDE_MODELS)[number];

export function isClaudeModel(value: unknown): value is ClaudeModel {
  return CLAUDE_MODELS.some((id) => id === value);
}
