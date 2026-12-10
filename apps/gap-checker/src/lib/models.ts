// Models a report can run on. Both run at medium effort (set in the Gap Checker service).
// Shared by the server and the page, so no server-only imports here.

export const MODELS = [
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-opus-5-5", label: "Opus 5.5" },
] as const;

export type ModelId = (typeof MODELS)[number]["id"];

export const DEFAULT_MODEL: ModelId = "claude-sonnet-5-5";

export function isModelId(value: unknown): value is ModelId {
  return MODELS.some((m) => m.id === value);
}

// MODEL in the environment picks the page's default; the service checks the ID.
export function defaultModel(): ModelId {
  const value = process.env.MODEL;
  if (value === undefined) return DEFAULT_MODEL;
  if (!isModelId(value)) throw new Error(`MODEL must be one of ${MODELS.map((m) => m.id).join(", ")}, got "${value}"`);
  return value;
}
