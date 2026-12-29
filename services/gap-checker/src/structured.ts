import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { withModelLog } from "./call-log.ts";
import { runClaudeCli } from "./claude-cli.ts";
import { runCodexCli } from "./codex-cli.ts";
import { isClaudeModel, type ClaudeModel } from "./models.ts";
import { isStructuredOutputFailure, mode, type Mode } from "./report.ts";

const codexModels = ["gpt-6.2-sol", "gpt-6.3-astra"] as const;
export type StructuredModel = ClaudeModel | (typeof codexModels)[number];

export function isStructuredModel(value: unknown): value is StructuredModel {
  return isClaudeModel(value) || codexModels.some(id => value === id);
}

/**
 * One structured-output call for other apps (the CV review's faithfulness
 * judge). GPT uses the signed-in Codex CLI. GAP_MODE selects the local
 * or remote path for Claude.
 */
export type StructuredResult<T> = {
  output: T;
  mode: Mode;
  model?: string;
  usage: { inputTokens?: number; outputTokens?: number };
};

export async function generateStructured<S extends z.ZodType>(options: {
  /** A label for the model call log, e.g. "judge" or "letter". */
  kind?: string;
  system: string;
  prompt: string;
  schema: S;
  model: StructuredModel;
  effort?: "low" | "medium" | "high";
  retry?: boolean;
}): Promise<StructuredResult<z.infer<S>>> {
  if (!isStructuredModel(options.model)) throw new Error("Unknown structured model");
  const effort = options.effort ?? "medium";
  const once = async (): Promise<StructuredResult<z.infer<S>>> => {
    const kind = options.kind ?? "structured";
    if (!isClaudeModel(options.model)) {
      const schema = z.toJSONSchema(options.schema);
      const request = { kind, mode: "local" as const, model: options.model, effort, system: options.system, prompt: options.prompt, schema };
      const result = await withModelLog(request, () => runCodexCli({ ...request, jsonSchema: schema }));
      return { ...result, mode: "local", output: options.schema.parse(result.output) };
    }
    if (mode() === "local") {
      const jsonSchema = { ...z.toJSONSchema(options.schema), $schema: undefined };
      const log = { kind, mode: "local" as const, model: options.model, effort, system: options.system, prompt: options.prompt, schema: jsonSchema };
      const result = await withModelLog(log, () =>
        runClaudeCli({ system: options.system, prompt: options.prompt, jsonSchema, model: options.model, effort }),
      );
      return { output: options.schema.parse(result.output), mode: "local", model: result.model, usage: result.usage };
    }
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("Remote mode needs ANTHROPIC_API_KEY (see services/gap-checker/README.md)");
    const log = { kind, mode: "remote" as const, model: options.model, effort, system: options.system, prompt: options.prompt, schema: z.toJSONSchema(options.schema) };
    const result = await withModelLog(log, async () => {
      const r = await generateText({
      model: anthropic(options.model),
      maxOutputTokens: 16000,
      output: Output.object({ schema: options.schema }),
      messages: [
        { role: "system", content: options.system },
        { role: "user", content: options.prompt },
      ],
      providerOptions: { anthropic: { effort, fallbacks: "default" } satisfies AnthropicLanguageModelOptions },
      });
      return Object.assign(r, { raw: { text: r.text, reasoning: r.reasoningText, finishReason: r.finishReason } });
    });
    return {
      output: options.schema.parse(result.output),
      mode: "remote",
      model: options.model,
      usage: { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens },
    };
  };
  return once().catch((e: unknown) => (options.retry !== false && isStructuredOutputFailure(e) ? once() : Promise.reject(e)));
}
