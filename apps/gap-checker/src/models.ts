// Models the eval can ask the service for; keep in step with services/gap-checker/src/models.ts.

export const MODELS = [{ id: "claude-opus-5-5", label: "Opus 5.5" }] as const;

export type ModelId = (typeof MODELS)[number]["id"];

export function isModelId(value: unknown): value is ModelId {
  return MODELS.some((m) => m.id === value);
}
