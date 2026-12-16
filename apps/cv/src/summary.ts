import { citableIn, cvEligible, formatRoleDate, readSkillRules, summaryCitable, type CvDraft, type DraftLine, type Fit, type Job, type v2 } from "@career/core";
import { generateStructured, isStructuredModel, type StructuredModel } from "@career/gap-checker";
import { z } from "zod";
import { reviewModel } from "./review.ts";

/**
 * The summary writer: a model writes a job CV's headline, descriptor and
 * Professional Summary from the job's posting and fit, every approved
 * CV-eligible Claim (not only the fit's) and the CV's other lines. Each
 * Summary sentence cites the Claims it draws on; citations a Summary may not
 * use are dropped, and the review judge checks every sentence like any line in
 * the user's own words. The headline and descriptor cite nothing (they are
 * positioning, as on the page).
 *
 * The writer and editor prompts live in packages/core/skills/cv-draft/rules.md.
 */

const prompts = readSkillRules("cv-draft", ["Summary writer instructions", "Summary editor instructions"]);
export const SUMMARY_INSTRUCTIONS = prompts["Summary writer instructions"];
export const EDITOR_INSTRUCTIONS = prompts["Summary editor instructions"];

export const summarySchema = z.object({
  headline: z.string().describe("The job title under the candidate's name, 2 to 5 words, plain text."),
  descriptor: z.string().describe('3 to 5 short items joined by " · ", plain text.'),
  supporting_cites: z.array(z.string()).describe("Additional evidence for the editor, if relevant."),
  headline_cites: z.array(z.string()).describe("Claim ids that support the headline and descriptor."),
  summary: z.array(
    z.object({
      text: z.string().describe("One sentence of the Professional Summary, plain text."),
      cites: z.array(z.string()).describe("Every Claim id this sentence draws on, as given."),
    }),
  ),
});

export type SummaryInput = { job: Job; fit: Fit; draft: CvDraft };

export type WrittenSummary = {
  headline: string;
  descriptor: string;
  summary: { text: string; cites: string[] }[];
  model?: string;
};

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const attr = (s: string) => escape(s).replace(/"/g, "&quot;");

export function summaryPrompt(input: SummaryInput, bank: v2.BankV2): string {
  const { job, fit, draft } = input;
  const citable = summaryCitable(bank);
  const eligible = cvEligible(bank);
  const reqs = new Map((job.requirements ?? []).map((r) => [r.id, r]));
  const fitLines = fit.lines.map((l) => {
    const r = reqs.get(l.ref);
    const cites = l.claims.filter((id) => eligible.has(id)).join(" ");
    return `  <requirement id="${attr(l.ref)}" need="${r?.need ?? "must"}" fit="${l.verdict}" claims="${cites}">${escape(r?.requirement ?? l.ref)}</requirement>`;
  });
  const roles = [...bank.roles()].sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const roleIds = new Set(roles.map((r) => r.id));
  const roleLines = roles.map(
    (r) => `  <role id="${r.id}" employer="${attr(r.employer)}" title="${attr(r.title)}" dates="${formatRoleDate(String(r.start))}–${formatRoleDate(String(r.end))}" />`,
  );
  const claims = [...citable]
    .sort()
    .map((id) => eligible.get(id)!)
    .map((c) => {
      const role = (c.links ?? []).find((l) => roleIds.has(l));
      const wordings = (c.wording ?? []).map((w) => `    <wording>${escape(w)}</wording>`).join("\n");
      return `  <claim id="${c.id}"${role ? ` role="${role}"` : ""}>\n    <statement>${escape(c.statement)}</statement>\n${wordings}\n  </claim>`;
    });
  const cvLines = [
    ...draft.skills.map((l) => `  <line section="skills">${escape(l.text)}</line>`),
    ...draft.roles.flatMap((r) => r.bullets.map((l) => `  <line section="role" role="${r.role}">${escape(l.text)}</line>`)),
    ...(draft.projects ?? []).flatMap((p) => p.bullets.map((l) => `  <line section="project">${escape(l.text)}</line>`)),
  ];
  return [
    `<job title="${attr(job.title)}"${job.company ? ` company="${attr(job.company)}"` : ""}>`,
    escape(job.posting),
    "</job>",
    "",
    `<fit>\n${fitLines.join("\n")}\n</fit>`,
    "",
    `<roles>\n${roleLines.join("\n")}\n</roles>`,
    "",
    `<claims>\n${claims.join("\n")}\n</claims>`,
    "",
    `<cv-lines>\n${cvLines.join("\n")}\n</cv-lines>`,
    "",
    "Write the headline, the descriptor and the Professional Summary.",
  ].join("\n");
}

export async function draftSummaryText(input: SummaryInput, bank: v2.BankV2, model: StructuredModel) {
  const result = await generateStructured({
    kind: "summary-writer",
    system: SUMMARY_INSTRUCTIONS,
    prompt: summaryPrompt(input, bank),
    schema: summarySchema,
    model,
    effort: "high",
  });
  return result.output;
}

const editorSchema = summarySchema.pick({ summary: true });

export async function editSummaryText(
  { job, fit }: Pick<SummaryInput, "job" | "fit">,
  bank: v2.BankV2,
  model: StructuredModel,
  first: z.infer<typeof summarySchema>,
): Promise<WrittenSummary> {
  const allowed = summaryCitable(bank);
  const eligible = cvEligible(bank);
  const ids = new Set([...first.summary.flatMap(line => line.cites), ...first.supporting_cites].filter(id => allowed.has(id)));
  const claims = [...ids].map(id => {
    const { statement, wording } = eligible.get(id)!;
    return { id, statement, wording };
  });
  const result = await generateStructured({
    kind: "summary-editor",
    system: EDITOR_INSTRUCTIONS,
    prompt: JSON.stringify({
      title: job.title, posting: job.posting,
      requirements: fit.lines.map(({ ref, verdict }) => ({
        requirement: job.requirements?.find(r => r.id === ref)?.requirement ?? ref, verdict,
      })),
      draft: first.summary.map(({ text, cites }) => ({ text, cites: cites.filter(id => ids.has(id)) })),
      claims,
    }),
    model,
    schema: editorSchema,
  });
  const { summary } = result.output;
  if (!summary.length || summary.some(line => !line.text.trim() || /<!--|-->/.test(line.text) ||
      !line.cites.length || line.cites.some(id => !ids.has(id)))) {
    throw new Error("The summary editor returned empty text or invalid citations. No revision saved.");
  }
  return { headline: first.headline, descriptor: first.descriptor, summary, model: result.model };
}

export async function writeSummaryText(input: SummaryInput, bank: v2.BankV2, model: StructuredModel): Promise<WrittenSummary> {
  const first = await draftSummaryText(input, bank, model);
  return editSummaryText(input, bank, model, first);
}

/** The writer's model: CV_SUMMARY_MODEL, else the judge's (Opus). */
export function summaryModel(): StructuredModel {
  const value = process.env.CV_SUMMARY_MODEL ?? reviewModel();
  if (!isStructuredModel(value)) throw new Error(`CV_SUMMARY_MODEL must be a known model id, got "${value}"`);
  return value;
}

const MAX_HEADLINE = 160;
const plain = (s: string) => s.replace(/\s+/g, " ").trim();
const usable = (s: string) => !!s && s.length <= MAX_HEADLINE && !/<!--|-->|\*\*/.test(s) && !s.startsWith("#") && !s.startsWith("- ");

/**
 * Puts the writer's answer into a draft: Summary sentences with the citations
 * a Summary may use (`allowed` plus `summaryCitable`); a sentence left with no
 * citation stays, so the review flags it. A headline or descriptor that could
 * not be saved by hand either keeps the draft's own.
 */
export function withSummary(draft: CvDraft, written: WrittenSummary, bank: v2.BankV2, allowed: Set<string>): CvDraft {
  const may = citableIn("summary", allowed, summaryCitable(bank));
  const summary: DraftLine[] = written.summary
    .map((s) => ({ text: plain(s.text), claims: [...new Set(s.cites.filter((id) => may.has(id)))] }))
    .filter((l) => l.text && !l.text.includes("<!--") && !l.text.includes("-->"));
  const headline = plain(written.headline);
  const descriptor = plain(written.descriptor);
  return {
    ...draft,
    summary,
    headline: usable(headline) ? headline : draft.headline,
    descriptor: usable(descriptor) ? descriptor : draft.descriptor,
  };
}
