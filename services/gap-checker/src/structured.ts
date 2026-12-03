import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { withModelLog } from "./call-log.ts";
import { runClaudeCli } from "./claude-cli.ts";
import type { ModelId } from "./models.ts";
import { isStructuredOutputFailure, mode, type Mode } from "./report.ts";

/**
 * One structured-output call for other apps (the CV review's faithfulness
 * judge): the same local (`claude -p`) or remote (API) path as the report,
 * picked by GAP_MODE, with one retry when the CLI gives up on the schema.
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
  model: ModelId;
  effort?: "low" | "medium" | "high";
}): Promise<StructuredResult<z.infer<S>>> {
  const effort = options.effort ?? "medium";
  const once = async (): Promise<StructuredResult<z.infer<S>>> => {
    const kind = options.kind ?? "structured";
    if (mode() === "local") {
      const jsonSchema = { ...z.toJSONSchema(options.schema), $schema: undefined };
      const log = { kind, mode: "local" as const, model: options.model, effort, system: options.system, prompt: options.prompt, schema: jsonSchema };
      const result = await withModelLog(log, () =>
        runClaudeCli({ system: options.system, prompt: options.prompt, jsonSchema, model: options.model, effort }),
      );
      return { output: options.schema.parse(result.output), mode: "local", model: result.model, usage: result.usage };
    }
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("Remote mode needs ANTHROPIC_API_KEY (see .env.example)");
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
  return once().catch((e: unknown) => (isStructuredOutputFailure(e) ? once() : Promise.reject(e)));
}
