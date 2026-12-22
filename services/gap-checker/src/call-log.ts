import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveDataRoot } from "@career/core";

/**
 * Optional log of every model call (fit check, CV judge, letter writer): the
 * full request and response as one JSON file per call. Off unless MODEL_LOG=1.
 * Files go to MODEL_LOG_DIR, else `logs/model-calls/` in the data folder.
 * Logging never fails a call: a write error is only printed.
 */
export type ModelCallLog = {
  kind: string;
  mode: "local" | "remote";
  model: string;
  effort?: string;
  system: string;
  prompt: string;
  schema: unknown;
  output?: unknown;
  /** The CLI's whole JSON answer, or the API's text, reasoning and finish reason. */
  raw?: unknown;
  usage?: unknown;
  error?: string;
  ms: number;
};

export function modelLogEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["1", "true", "yes"].includes((env.MODEL_LOG ?? "").trim().toLowerCase());
}

export function modelLogDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.MODEL_LOG_DIR?.trim() || join(resolveDataRoot({ env }), "logs", "model-calls");
}

/** Writes one call; returns the file path, or undefined when off or on a write error. */
export function writeModelLog(
  entry: ModelCallLog,
  options: { env?: NodeJS.ProcessEnv; now?: Date } = {},
): string | undefined {
  const env = options.env ?? process.env;
  if (!modelLogEnabled(env)) return undefined;
  const now = options.now ?? new Date();
  try {
    const dir = modelLogDir(env);
    mkdirSync(dir, { recursive: true });
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const file = join(dir, `${stamp}-${entry.kind}-${entry.model}-${randomBytes(3).toString("hex")}.json`);
    writeFileSync(file, `${JSON.stringify({ at: now.toISOString(), ...entry }, null, 2)}\n`);
    return file;
  } catch (e) {
    console.error(`Model call log not written: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}

/** Runs one call and logs it (also when it throws). */
export async function withModelLog<T extends { output?: unknown; raw?: unknown; usage?: unknown; model?: string }>(
  request: Omit<ModelCallLog, "output" | "raw" | "usage" | "error" | "ms">,
  call: () => Promise<T>,
): Promise<T> {
  if (!modelLogEnabled() || request.kind === "restricted-fit" || request.kind === "cv-v3") return call();
  const start = Date.now();
  try {
    const result = await call();
    writeModelLog({ ...request, model: result.model ?? request.model, output: result.output, raw: result.raw, usage: result.usage, ms: Date.now() - start });
    return result;
  } catch (e) {
    writeModelLog({ ...request, error: e instanceof Error ? e.message : String(e), ms: Date.now() - start });
    throw e;
  }
}
