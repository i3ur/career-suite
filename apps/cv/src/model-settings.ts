import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataFolder, findDataRoot } from "@career/core";
import { GapError, isModelId, isStructuredModel, type ModelId, type StructuredModel } from "@career/gap-checker";
import { parse } from "smol-toml";
import { z } from "zod";

const effortSchema = z.enum(["low", "medium", "high"]);
export type ModelEffort = z.infer<typeof effortSchema>;
export type ModelSettings = { model: StructuredModel; effort: ModelEffort };
export type ModelOverride = { model?: unknown; effort?: unknown };

const DEFAULT_CV_MODEL = "claude-opus-5-5";

const settings = z.strictObject({
  model: z.custom<StructuredModel>(isStructuredModel, "Expected a supported Claude or GPT model ID").optional(),
  effort: effortSchema.optional(),
});
const fileSchema = z.strictObject({
  cv: z.strictObject({
    summary: z.strictObject({
      writer: settings.optional(),
      editor: settings.optional(),
      evaluator: settings.optional(),
    }).optional(),
    review: settings.optional(),
    critique: settings.extend({
      model: z.custom<ModelId>(isModelId, "Expected a supported Claude model ID").optional(),
    }).optional(),
  }).optional(),
});

function readModelFile(root: string | undefined): z.infer<typeof fileSchema> | undefined {
  if (root === undefined) return undefined;
  const file = dataFolder(root).models;
  let contents: string;
  try {
    contents = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  return parseModelFile(contents, file);
}

function parseModelFile(contents: string, file: string) {
  let input: unknown;
  try {
    input = parse(contents);
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`, { cause: error });
  }
  const result = fileSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map(issue => `${issue.path.join(".") || "root"}: ${issue.message}`);
    throw new Error(`${file}: ${issues.join("; ")}`);
  }
  return result.data;
}

/** Install a validated file without replacing configuration created by another command. */
export function initCvModelSettings(source: string, root: string): string {
  const contents = readFileSync(source, "utf8");
  parseModelFile(contents, source);
  const path = dataFolder(root).models;
  const temp = mkdtempSync(join(root, ".models-"));
  try {
    const staged = dataFolder(temp).models;
    writeFileSync(staged, contents, { mode: 0o600 });
    linkSync(staged, path);
    return path;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new GapError(`Model configuration already exists at ${path}.`, 409);
    throw error;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function environmentModel(env: NodeJS.ProcessEnv, key: "REVIEW_MODEL" | "CV_SUMMARY_MODEL") {
  const model = env[key];
  if (model === undefined) return undefined;
  if (key === "REVIEW_MODEL" ? !isModelId(model) : !isStructuredModel(model)) {
    const provider = key === "REVIEW_MODEL" ? "Claude" : "Claude or GPT";
    throw new Error(`${key} must be a supported ${provider} model ID, got "${model}"`);
  }
  return model as StructuredModel;
}

/** Read once per operation so the two passes and any preview calls share a snapshot. */
export function loadCvModelSettings(root = findDataRoot(), env = process.env) {
  const file = readModelFile(root);
  const cv = file?.cv;
  const tasks = {
    "cv.summary.writer": { settings: cv?.summary?.writer, effort: "high", envKey: "CV_SUMMARY_MODEL", legacyReview: true },
    "cv.summary.editor": { settings: cv?.summary?.editor, effort: "medium", envKey: "CV_SUMMARY_MODEL", legacyReview: true },
    "cv.summary.evaluator": { settings: cv?.summary?.evaluator, effort: "medium" },
    "cv.review": { settings: cv?.review, effort: "medium", envKey: "REVIEW_MODEL" },
    "cv.critique": { settings: cv?.critique, effort: "high", legacyReview: true },
  } satisfies Record<string, {
    settings?: Partial<ModelSettings>;
    effort: ModelEffort;
    envKey?: Parameters<typeof environmentModel>[1];
    legacyReview?: boolean;
  }>;

  function resolve(task: keyof typeof tasks, override: ModelOverride = {}): ModelSettings {
    const explicit = settings.safeParse({ model: override.model, effort: override.effort });
    if (!explicit.success) {
      const issue = explicit.error.issues[0]!;
      throw new GapError(`${String(issue.path[0])}: ${issue.message}.`, 400);
    }
    if (task === "cv.critique" && explicit.data.model !== undefined && !isModelId(explicit.data.model)) {
      throw new GapError("cv.critique requires a supported Claude model ID.", 400);
    }
    const entry = tasks[task];
    const model = explicit.data.model
      ?? ("envKey" in entry ? environmentModel(env, entry.envKey) : undefined)
      ?? entry.settings?.model
      ?? ("legacyReview" in entry ? environmentModel(env, "REVIEW_MODEL") : undefined)
      ?? (task === "cv.summary.evaluator" ? undefined : DEFAULT_CV_MODEL);
    if (model === undefined) {
      throw new Error("Choose a model for cv.summary.evaluator in models.toml or pass --evaluator MODEL.");
    }
    const effort = explicit.data.effort ?? entry.settings?.effort ?? entry.effort;
    return { model, effort };
  }
  return { resolve, hasFile: file !== undefined };
}

export function summarySettings(resolve: ReturnType<typeof loadCvModelSettings>["resolve"], override?: ModelOverride) {
  return {
    writer: resolve("cv.summary.writer", override),
    editor: resolve("cv.summary.editor", override),
  };
}
