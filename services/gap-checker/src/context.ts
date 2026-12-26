import type { JobContext } from "@career/core";
import { z } from "zod";
import type { ModelId } from "./models.ts";
import { contextInstructions, contextSchema, postingPrompt, reportSchema, type ContextItem } from "./report.ts";
import { generateStructured } from "./structured.ts";

/** What a posting says beside its requirements: as the model's list, and as the fields a saved job keeps. */

const FIELDS = { duty: "duties", "role-stack": "roleStack", "company-stack": "companyStack", stack: "stack", interview: "interview" } as const;
const KINDS = Object.keys(FIELDS) as ContextItem["kind"][];

/** The job fields for a fresh read. No interview step gives an empty list: looked for, not described. */
export function toJobContext(context: ContextItem[]): JobContext {
  const items = (kind: ContextItem["kind"]) => context.filter((c) => c.kind === kind).map((c) => c.item);
  return {
    duties: items("duty"),
    roleStack: items("role-stack"),
    companyStack: items("company-stack"),
    interview: items("interview"),
    stack: undefined,
  };
}

export function fromJobContext(job: JobContext): ContextItem[] {
  return KINDS.flatMap((kind) => (job[FIELDS[kind]] ?? []).map((item) => ({ item, kind })));
}

const LABELS: Record<ContextItem["kind"], string> = {
  duty: "Duties", "role-stack": "Role stack", "company-stack": "Company stack", stack: "Stack (role and company not kept apart)", interview: "Interview process",
};

/** The context as text lines for the CLI. */
export function contextLines(job: JobContext): string[] {
  return KINDS.flatMap((kind) => {
    const items = job[FIELDS[kind]];
    if (items?.length) return [`${LABELS[kind]}, not rated: ${items.join("; ")}`];
    return kind === "interview" && items ? [`${LABELS[kind]}: not described in the posting`] : [];
  });
}

const contextReadSchema = z.object({ postingFound: reportSchema.shape.postingFound, context: contextSchema });
export type ContextRead = z.infer<typeof contextReadSchema>;

/** Reads only the context: no bank and no ratings. */
export async function readContext(posting: string, model: ModelId): Promise<ContextRead> {
  const result = await generateStructured({ kind: "context", system: contextInstructions(), prompt: postingPrompt(posting), schema: contextReadSchema, model });
  return result.output;
}
