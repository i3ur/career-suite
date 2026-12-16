import { cvEligible, readSkillRules, reviewLines, type CvDraft, type JudgeFinding, type ReviewLine, type v2 } from "@career/core";
import { generateStructured, type StructuredModel } from "@career/gap-checker";
import { z } from "zod";
import type { ModelEffort } from "./model-settings.ts";

/**
 * Review of a CV draft (roadmap 1.5), part two: the faithfulness judge. It
 * reads each line in its own words next to the Claims it cites and asks one
 * question: does the line say more than they support? ("CV review rules"
 * doc, roadmap 0.9). Lines that copy a cited Claim's wording or statement are
 * not sent: a copy cannot say more. Numbers are the code check's job.
 *
 * The judge's system prompt is read from packages/core/skills/cv-draft/rules.md
 * ("## Judge instructions"); the request around it (schema, line choice,
 * prompt wrappers) stays here.
 */

export const JUDGE_INSTRUCTIONS = readSkillRules("cv-draft", ["Judge instructions"])["Judge instructions"];

export const judgeSchema = z.object({
  lines: z.array(
    z.object({
      id: z.string().describe("The line's id, as given."),
      verdict: z.enum(["supported", "adds"]),
      reason: z.string().describe('For "adds": what the line adds, in one sentence, naming the word or phrase. For "supported": empty or a few words.'),
    }),
  ),
});

export type JudgeResult = {
  findings: JudgeFinding[];
  /** Lines sent to the judge (lines in their own words). */
  judged: number;
  model?: string;
  mode?: string;
};

const norm = (s: string) =>
  s
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.;]$/, "")
    .toLowerCase();

/** Lines that are not a copy of one of their cited Claims' wordings or statement. */
export function linesToJudge(draft: CvDraft, bank: v2.BankV2): ReviewLine[] {
  const eligible = cvEligible(bank);
  return reviewLines(draft).filter((l) => {
    const cited = l.claims.map((id) => eligible.get(id)).filter((c) => !!c);
    if (!cited.length) return false; // the code check blocks it already
    const copies = new Set(cited.flatMap((c) => [c.statement, ...(c.wording ?? [])]).map(norm));
    return !copies.has(norm(l.text));
  });
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function judgePrompt(lines: ReviewLine[], bank: v2.BankV2): string {
  const eligible = cvEligible(bank);
  const ids = [...new Set(lines.flatMap((l) => l.claims))].filter((id) => eligible.has(id)).sort();
  const claims = ids.map((id) => {
    const c = eligible.get(id)!;
    const wordings = (c.wording ?? []).map((w) => `    <wording>${escape(w)}</wording>`).join("\n");
    return `  <claim id="${id}">\n    <statement>${escape(c.statement)}</statement>\n${wordings}\n  </claim>`;
  });
  const out = lines.map((l) => {
    const role = l.role
      ? ` role="${escape(`${l.role.heading}, ${l.role.dates}`)}"`
      : l.project
        ? ` project="${escape(l.project)}"`
        : "";
    return `  <line id="${l.at}" section="${l.section}"${role} cites="${l.claims.join(" ")}">${escape(l.text)}</line>`;
  });
  return `<claims>\n${claims.join("\n")}\n</claims>\n\n<cv-lines>\n${out.join("\n")}\n</cv-lines>\n\nAnswer once for every line id.`;
}

export async function judgeDraft(draft: CvDraft, bank: v2.BankV2, model: StructuredModel, effort?: ModelEffort): Promise<JudgeResult> {
  const lines = linesToJudge(draft, bank);
  if (!lines.length) return { findings: [], judged: 0 };
  const result = await generateStructured({ kind: "cv-judge", system: JUDGE_INSTRUCTIONS, prompt: judgePrompt(lines, bank), schema: judgeSchema, model, effort });
  const byId = new Map(result.output.lines.map((l) => [l.id, l]));
  const missing = lines.filter((l) => !byId.has(l.at));
  if (missing.length) throw new Error(`The judge left out line${missing.length > 1 ? "s" : ""} ${missing.map((l) => l.at).join(", ")}; review again.`);
  const findings = lines
    .filter((l) => byId.get(l.at)!.verdict === "adds")
    .map((l) => ({ at: l.at, text: l.text, reason: byId.get(l.at)!.reason }));
  return { findings, judged: lines.length, model: result.model, mode: result.mode };
}
