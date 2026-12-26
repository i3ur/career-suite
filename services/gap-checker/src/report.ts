import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { readSkillRules } from "@career/core";
import { renderBank, type GapBank } from "./bank.ts";
import { checkCitations, type CheckedReport } from "./citations.ts";
import { withModelLog } from "./call-log.ts";
import { runClaudeCli } from "./claude-cli.ts";
import { DEFAULT_MODEL, isModelId, MODELS, type ModelId } from "./models.ts";

export const contextSchema = z
  .array(
    z.object({
      item: z.string().describe("One duty, technology or interview step, in a few words."),
      kind: z.enum(["duty", "role-stack", "company-stack", "interview"]),
    }),
  )
  .describe("The role's duties, its stack, the company's stack and the interview steps. Not rated. Never a perk.");

export const reportSchema = z.object({
  postingFound: z
    .boolean()
    .describe(
      "False if the text is not one job posting (a job list, an error or login page, a bare link). A real posting that states few or no requirements is still a posting.",
    ),
  summary: z
    .string()
    .describe(
      "Two or three sentences on overall fit. If the posting states few or no requirements, say so first. If postingFound is false, only one sentence saying what the text is, with no advice.",
    ),
  fewRequirements: z
    .boolean()
    .describe("True if the posting itself states fewer than 3 requirements of the candidate, so a short list is the posting's, not a cut-off answer."),
  requirements: z.array(
    z.object({
      requirement: z.string().describe("One requirement the posting states, in a few words. Never a perk, duty or product detail."),
      kind: z.enum(["must", "nice"]).describe("nice only when the posting marks it optional (nice to have, a plus, bonus, preferred, ideally); otherwise must."),
      verdict: z.enum(["strong", "partial", "gap"]),
      reasoning: z.string().describe("Why this verdict, citing what the claims do and do not say."),
      claimIds: z.array(z.string()).describe("Evidence labels that support the verdict or a stated limitation."),
    }),
  ),
  context: contextSchema,
});

/** "stack": a job checked before the role's and the company's stack were kept apart. */
export type ContextItem = { item: string; kind: z.infer<typeof contextSchema>[number]["kind"] | "stack" };
export type Report = Omit<z.infer<typeof reportSchema>, "context"> & { context: ContextItem[] };

/**
 * A saved job's requirement list (roadmap 1.2). When a check gets one, the
 * model rates exactly these items instead of reading requirements out of the
 * posting again, so the same job always yields the same lines in the same
 * order, and a gap keeps its id (R1, R2 ...) from one check to the next.
 */
export type FixedRequirement = { id: string; requirement: string; kind: "must" | "nice" };

export function fixedReportSchema(ids: [string, ...string[]]) {
  return z.object({
    postingFound: reportSchema.shape.postingFound,
    summary: reportSchema.shape.summary,
    fewRequirements: reportSchema.shape.fewRequirements,
    requirements: z.array(
      z.object({
        id: z.enum(ids).describe("The requirement's id from the <requirements> list."),
        verdict: z.enum(["strong", "partial", "gap"]),
        reasoning: z.string().describe("Why this verdict, citing what the claims do and do not say."),
        claimIds: z.array(z.string()).describe("Evidence labels that support the verdict or a stated limitation."),
      }),
    ),
  });
}

type FixedOutput = z.infer<ReturnType<typeof fixedReportSchema>>;

/** The ids of the list the model left out. */
export function missingIds(output: FixedOutput, fixed: FixedRequirement[]): string[] {
  const rated = new Set(output.requirements.map((r) => r.id));
  return fixed.map((f) => f.id).filter((id) => !rated.has(id));
}

/**
 * A fixed-list answer as an ordinary Report: the list's own wording and order, one line per item.
 * Context is read once with the requirements and saved on the job (jobs.ts puts it back), so a fixed check does not ask for it.
 */
export function fromFixed(output: FixedOutput, fixed: FixedRequirement[]): Report {
  const byId = new Map(output.requirements.map((r) => [r.id, r]));
  return {
    postingFound: output.postingFound,
    summary: output.summary,
    fewRequirements: output.fewRequirements,
    context: [],
    requirements: fixed.flatMap((f) => {
      const rated = byId.get(f.id);
      return rated ? [{ requirement: f.requirement, kind: f.kind, verdict: rated.verdict, reasoning: rated.reasoning, claimIds: rated.claimIds }] : [];
    }),
  };
}

export function fixedPrompt(fixed: FixedRequirement[]): string {
  const lines = fixed.map((f) => `${f.id} [${f.kind}] ${f.requirement}`);
  return `<requirements>\n${lines.join("\n")}\n</requirements>\n\n${fitRules()["Fixed requirement list"]}`;
}

// The prompt text lives in job-fit's rules.md, so the step can be tuned there
// (see that file for the eval to run after a change). Read once, on first use.
const SECTIONS = ["System prompt", "Context", "Context only", "Field evidence", "Fixed requirement list"] as const;
let rules: Record<(typeof SECTIONS)[number], string> | undefined;

function fitRules() {
  rules ??= readSkillRules("job-fit", [...SECTIONS]);
  return rules;
}

/** The system prompt, before the bank. */
export function instructions(): string {
  const rules = fitRules();
  return [rules["System prompt"], rules.Context, rules["Field evidence"]].join("\n\n");
}

/** The system prompt of a context-only read: no bank, no ratings. */
export function contextInstructions(): string {
  const rules = fitRules();
  return rules["Context only"] + "\n\n" + rules.Context;
}

export type Mode = "local" | "remote";

// GAP_MODE=local: Claude Code CLI on the developer's subscription.
// remote: Anthropic API through the AI SDK; needs ANTHROPIC_API_KEY.
export function mode(): Mode {
  const value = process.env.GAP_MODE ?? "local";
  if (value !== "local" && value !== "remote") throw new Error(`GAP_MODE must be "local" or "remote", got "${value}"`);
  return value;
}

// A real posting has more requirements than this. The eval caught a report
// that stopped after its first line; one retry fixed it. A posting that itself
// states fewer (fewRequirements) is not retried: a retry would pad it.
export const MIN_REQUIREMENTS = 3;

export function isTooShort(report: Report): boolean {
  return report.postingFound && !report.fewRequirements && report.requirements.length < MIN_REQUIREMENTS;
}

export function isStructuredOutputFailure(error: unknown): boolean {
  return error instanceof Error && error.message.includes("error_max_structured_output_retries");
}

export async function generateReport(
  bank: GapBank,
  posting: string,
  model: ModelId,
  fixed?: FixedRequirement[],
): Promise<CheckedReport> {
  if (fixed?.length) return generateFixed(bank, posting, model, fixed);
  const once = async (): Promise<CheckedReport> => {
    const out = await generateOnce(bank, postingPrompt(posting), reportSchema, model);
    return { ...checkCitations(reportSchema.parse(out.output), bank), ...out.meta };
  };
  // Sonnet sometimes fails the CLI's JSON-schema check several times in a row
  // (error_max_structured_output_retries: 3 of 36 reports on 2026-11-17); a fresh call works.
  const generate = () => once().catch((e: unknown) => (isStructuredOutputFailure(e) ? once() : Promise.reject(e)));
  const first = await generate();
  if (!isTooShort(first.report)) return first;
  const second = await generate();
  const best = second.report.requirements.length >= first.report.requirements.length ? second : first;
  return { ...best, retried: true };
}

async function generateFixed(bank: GapBank, posting: string, model: ModelId, fixed: FixedRequirement[]): Promise<CheckedReport> {
  const schema = fixedReportSchema(fixed.map((f) => f.id) as [string, ...string[]]);
  const prompt = `${postingPrompt(posting)}\n\n${fixedPrompt(fixed)}`;
  const once = async () => {
    const out = await generateOnce(bank, prompt, schema, model);
    return { output: schema.parse(out.output), meta: out.meta };
  };
  const generate = () => once().catch((e: unknown) => (isStructuredOutputFailure(e) ? once() : Promise.reject(e)));
  let result = await generate();
  let retried = false;
  // A line left out would drop out of the gap list as if the bank now covered it; ask once more.
  if (result.output.postingFound && missingIds(result.output, fixed).length) {
    const second = await generate();
    retried = true;
    if (missingIds(second.output, fixed).length <= missingIds(result.output, fixed).length) result = second;
  }
  const missing = result.output.postingFound ? missingIds(result.output, fixed) : [];
  if (missing.length) throw new Error(`The report left out requirement${missing.length > 1 ? "s" : ""} ${missing.join(", ")}; try again.`);
  return { ...checkCitations(fromFixed(result.output, fixed), bank), ...result.meta, ...(retried ? { retried } : {}) };
}

type Meta = Pick<CheckedReport, "mode" | "model" | "usage">;

async function generateOnce(bank: GapBank, prompt: string, schema: z.ZodType, model: ModelId): Promise<{ output: unknown; meta: Meta }> {
  return mode() === "local" ? generateLocal(bank, prompt, schema, model) : generateRemote(bank, prompt, schema, model);
}

// Explicit, because the default differs by model (Sonnet 5.5: high, Opus 5.5: medium).
const EFFORT = "medium";

// GAP_MODEL in the environment picks the default; the page can override it per report.
export function defaultModel(): ModelId {
  const value = process.env.GAP_MODEL;
  if (value === undefined) return DEFAULT_MODEL;
  if (!isModelId(value)) throw new Error(`GAP_MODEL must be one of ${MODELS.map((m) => m.id).join(", ")}, got "${value}"`);
  return value;
}

export function postingPrompt(posting: string): string {
  return `<posting>\n${posting}\n</posting>`;
}

async function generateLocal(bank: GapBank, prompt: string, schema: z.ZodType, model: ModelId): Promise<{ output: unknown; meta: Meta }> {
  const system = `${instructions()}\n\n${renderBank(bank)}`;
  // The CLI's validator does not know zod's draft 2020-12 $schema URI.
  const jsonSchema = { ...z.toJSONSchema(schema), $schema: undefined };
  const result = await withModelLog({ kind: "fit", mode: "local", model, effort: EFFORT, system, prompt, schema: jsonSchema }, () =>
    runClaudeCli({ system, prompt, jsonSchema, model, effort: EFFORT }),
  );
  return { output: result.output, meta: { mode: "local", model: result.model, usage: result.usage } };
}

async function generateRemote(bank: GapBank, prompt: string, schema: z.ZodType, model: ModelId): Promise<{ output: unknown; meta: Meta }> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Remote mode needs ANTHROPIC_API_KEY (see services/gap-checker/README.md)");
  const request = { kind: "fit", mode: "remote" as const, model, effort: EFFORT, system: `${instructions()}\n\n${renderBank(bank)}`, prompt, schema: z.toJSONSchema(schema) };
  const result = await withModelLog(request, async () => {
    const r = await generateText({
    model: anthropic(model),
    maxOutputTokens: 16000,
    output: Output.object({ schema }),
    messages: [
      { role: "system", content: instructions() },
      {
        // The bank changes rarely, so it is cached across requests.
        role: "system",
        content: renderBank(bank),
        providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      },
      { role: "user", content: prompt },
    ],
    providerOptions: {
      anthropic: {
        effort: EFFORT,
        // On a safety refusal the API retries on a fallback model itself.
        fallbacks: "default",
      } satisfies AnthropicLanguageModelOptions,
    },
    });
    return Object.assign(r, { raw: { text: r.text, reasoning: r.reasoningText, finishReason: r.finishReason } });
  });

  return {
    output: result.output,
    meta: {
      mode: "remote",
      model,
      usage: {
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
        cacheReadTokens: result.usage.inputTokenDetails.cacheReadTokens,
      },
    },
  };
}
