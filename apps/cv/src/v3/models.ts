import { generateStructured, GapError } from "@career/gap-checker";
import { readSkillRules, renderInput, v3, type CvDraft, type CvReview, type DraftLine } from "@career/core";
import { z } from "zod";
import type { DraftDeps } from "../draft.ts";
import { loadCvModelSettings, summarySettings, type ModelOverride, type ModelSettings } from "../model-settings.ts";
import { allLines, assertRevision, check, exactWording, modelLines, plan, requireDraft, type Line } from "./draft.ts";
import { modelEvidence, support } from "./evidence.ts";
import { digest, locations, plainLine, write } from "./store.ts";

type Bank = v3.Snapshot;
type CvCall = "summary" | "review";
export type CallBody = ModelOverride & {
  revision?: unknown; revisionToken?: unknown; template?: unknown; preview?: unknown;
};

const summaryLine = z.object({ text: z.string(), cites: z.array(z.string()) });
const editorSchema = z.object({ summary: z.array(summaryLine) });
const writerSchema = editorSchema.extend({ headline: summaryLine, descriptor: summaryLine });
const judgeSchema = z.object({
  lines: z.array(
    z.object({
      id: z.string().describe("The line's id, as given."),
      verdict: z.enum(["supported", "adds"]),
      reason: z.string().describe('For "adds": what the line adds, in one sentence, naming the word or phrase. For "supported": empty or a few words.'),
    }),
  ),
});
const prompts = readSkillRules("cv-draft", ["Summary instructions", "Summary editor instructions", "Judge instructions"]);
export const SUMMARY_INSTRUCTIONS = prompts["Summary instructions"];
export const JUDGE_INSTRUCTIONS = prompts["Judge instructions"];
export const EDITOR_INSTRUCTIONS = SUMMARY_INSTRUCTIONS + "\n\n" + prompts["Summary editor instructions"];

function factsFor(lines: Line[], p: ReturnType<typeof plan>) {
  return [...new Set(lines.flatMap(l => l.claims))].sort().flatMap(key => p.facts.get(key) ?? []);
}

function summaryFacts(bank: Bank, p: ReturnType<typeof plan>, draft: CvDraft) {
  const job = p.source.job;
  const query = [job?.title ?? "", ...(job?.requirements?.map(r => r.requirement) ?? []), job?.posting ?? ""].join(" ");
  const related = v3.relatedTo(bank, query);
  const picked = new Set([...draft.skills, ...draft.roles.flatMap(r => r.bullets), ...(draft.projects ?? []).flatMap(p => p.bullets)]
    .flatMap(l => l.claims));
  const usedRoles = new Set([...picked].flatMap(key => p.facts.get(key)?.context.role.ids ?? []));
  return [...p.summary].sort().flatMap(key => {
    const fact = p.facts.get(key);
    if (!fact || fact.citation.id === "PERSON" && !picked.has(key) &&
      !query.toLowerCase().includes(String(fact.value).toLowerCase())) return [];
    return picked.has(key) || usedRoles.has(fact.citation.id) || related.has(fact.citation.id) ? [fact] : [];
  });
}

export function binding(draft: CvDraft, target: string, bank: Bank, deps: DraftDeps) {
  const p = plan(target, draft, bank, deps);
  const lines = allLines(draft);
  const facts = factsFor(lines, p);
  const items = lines.flatMap(line => exactWording(line, p.wordings) ?? []);
  const checked = check(draft, p, bank);
  const record = { judgePolicy: 2, draft, render: renderInput(draft, { citations: false, omitEmpty: true }), evidence: support(bank, facts), wordings: items, checked };
  return { record, digest: digest(record), p, facts, lines };
}

function callContext(target: string, type: CvCall, draft: CvDraft, body: CallBody, bank: Bank, deps: DraftDeps) {
  const { resolve } = loadCvModelSettings(locations(deps).data);
  const inputs = binding(draft, target, bank, deps);
  const { p } = inputs;
  const { writer, editor } = summarySettings(resolve, body);
  const settings = type === "summary" ? [writer, editor] : [resolve("cv.review", body)];
  const facts = type === "summary" ? summaryFacts(bank, p, draft) : factsFor(modelLines(draft, p), p);
  const scope = digest([bank.dir, locations(deps).root, type, target, inputs.digest, settings, support(bank, facts)]);
  const entries = modelEvidence(bank, facts, type === "summary").map((value, i) => ({ ...value, label: "E" + (i + 1) }));
  return { ...inputs, settings, scope, entries, labels: new Map(entries.map(({ key, label }) => [key, label])), identity: v3.identifies(bank) };
}

async function call<S extends z.ZodType>(
  deps: DraftDeps, settings: ModelSettings, system: string, input: unknown, schema: S,
) {
  try {
    return await (deps.callModel ?? generateStructured)({ kind: "cv-v3", retry: false, ...settings, system, prompt: JSON.stringify(input), schema });
  } catch {
    throw new GapError("The CV model call failed. Retry.", 500);
  }
}

function labelled(line: DraftLine, labels: Map<string, string>, sensitive: (text: string) => boolean) {
  const cites = line.claims.map(key => labels.get(key));
  return cites.length && cites.every(label => !!label) && !sensitive(line.text) ? { text: line.text, cites } : undefined;
}

function checkText(text: string, sensitive: (text: string) => boolean) {
  if (sensitive(text)) throw new GapError("Your name, contact details or a bank ID were found in a model input or output. Review the text.", 409);
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** One entry per sentence. A sentence ends only before a space, so ".NET" stays whole. */
export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (parts.length && !/\s$/.test(parts.at(-1)!)) parts[parts.length - 1] += segment;
    else parts.push(segment);
  }
  return parts.map(part => part.trim()).filter(Boolean);
}

export async function writtenSummary(target: string, draft: CvDraft, body: CallBody, bank: Bank, deps: DraftDeps) {
  const ctx = callContext(target, "summary", draft, body, bank, deps);
  const job = ctx.p.source.job;
  if (!job) throw new GapError("A generic CV uses the Summary from its Setup or your edits.", 400);
  checkText(job.posting, ctx.identity);
  const jobInput = { posting: job.posting, requirements: job.requirements?.map(r => r.requirement) ?? [] };
  for (const requirement of jobInput.requirements) checkText(requirement, ctx.identity);
  const input = {
    ...jobInput, evidence: ctx.entries.map(({ label, fact }) => ({ label, ...fact })),
    lines: ctx.lines.filter(l => ["role", "project", "skills"].includes(l.section)).flatMap(l => labelled(l, ctx.labels, ctx.identity) ?? []),
  };
  if (!ctx.entries.length) throw new GapError("No evidence for the Summary. Approve a Wording or select context first.", 409);
  const first = await call(deps, ctx.settings[0]!, SUMMARY_INSTRUCTIONS, input, writerSchema);
  const from = (entries: typeof ctx.entries, item: z.infer<typeof summaryLine>): DraftLine => {
    const text = plainLine(item.text);
    checkText(text, ctx.identity);
    const keys = item.cites.map(label => entries.find(e => e.label === label)?.key);
    if (keys.some(key => !key) || text && !keys.length) throw new GapError("The Summary model returned an unsupported citation.", 422);
    return { text, claims: [...new Set(keys as string[])] };
  };
  const top = from(ctx.entries, first.output.headline);
  const sub = from(ctx.entries, first.output.descriptor);
  const initial = first.output.summary.map(l => from(ctx.entries, l)).filter(l => l.text);
  const editorLines = initial.flatMap(l => labelled(l, ctx.labels, ctx.identity) ?? []);
  const citedLabels = new Set(editorLines.flatMap(l => l.cites));
  const editFacts = ctx.entries.filter(e => citedLabels.has(e.label));
  if (callContext(target, "summary", draft, body, deps.readBank(), deps).scope !== ctx.scope)
    throw new GapError("Evidence or model settings changed before the Summary editor call. Retry.", 409);
  const second = await call(deps, ctx.settings[1]!, EDITOR_INSTRUCTIONS,
    { ...jobInput, evidence: editFacts.map(({ label, fact }) => ({ label, ...fact })), summary: editorLines }, editorSchema);
  const summary = second.output.summary.map(l => from(editFacts, l)).flatMap(l =>
    splitSentences(l.text).map(text => ({ text, claims: l.claims })));
  if (!summary.length) throw new GapError("The Summary editor returned no supported lines.", 422);
  if (callContext(target, "summary", draft, body, deps.readBank(), deps).scope !== ctx.scope)
    throw new GapError("Evidence or selection changed while writing the Summary. Retry.", 409);
  return { ...draft, headline: plainLine(top.text, 160), headlineCitations: top.claims,
    descriptor: plainLine(sub.text, 160), descriptorCitations: sub.claims, summary };
}

export type BoundReview = { review: CvReview; binding: string; reviewDigest: string };

/**
 * Reviews the saved draft: the code check, then the faithfulness judge. Every
 * finding blocks approval, except a judge flag the user accepts.
 */
export async function reviewSavedDraft(target: string, body: CallBody, deps: DraftDeps): Promise<CvReview> {
  const bank = deps.readBank();
  const draft = requireDraft(target, deps);
  if (body.revision !== undefined) assertRevision(target, draft, body, deps);
  const ctx = callContext(target, "review", draft, body, bank, deps);
  const code = [...ctx.record.checked];
  const lines = modelLines(draft, ctx.p).flatMap((line, i) => {
    const sanitized = labelled(line, ctx.labels, ctx.identity);
    if (!sanitized) {
      code.push({ at: line.at, code: "not-public", message: "This line uses your name or contact details, which never go to the Judge. Keep them in the header." });
      return [];
    }
    const calculation = exactWording(line, ctx.p.wordings)?.calculation;
    return [{ ...sanitized, calculation, id: "L" + (i + 1), line }];
  });
  const judge: CvReview["judge"] = [];
  let model: string | undefined;
  if (lines.length && !code.length) {
    const result = await call(deps, ctx.settings[0]!, JUDGE_INSTRUCTIONS, {
      evidence: ctx.entries.map(({ label, fact }) => ({ label, ...fact })),
      lines: lines.map(({ line, ...l }) => ({ ...l, section: line.section })),
    }, judgeSchema);
    const byId = new Map(result.output.lines.map(item => [item.id, item]));
    if (result.output.lines.length !== lines.length || byId.size !== lines.length || lines.some(l => !byId.has(l.id)))
      throw new GapError("The Judge did not return one verdict for each line. Review again.", 422);
    for (const { line, id } of lines) {
      const finding = byId.get(id)!;
      if (finding.verdict !== "adds") continue;
      judge.push({ at: line.at, text: line.text,
        reason: ctx.identity(finding.reason) ? "The Judge flagged unsupported content. Check the cited facts locally." : finding.reason });
    }
    model = result.model;
  }
  const saved = requireDraft(target, deps);
  if (binding(saved, target, deps.readBank(), deps).digest !== ctx.digest)
    throw new GapError("The Draft or its support changed during Review. Review again.", 409);
  const review: CvReview = { id: "REVIEW-" + target, cv: draft.id, revision: draft.revision, checked: deps.today(),
    code, judge, judged: code.length ? 0 : lines.length, result: code.length || judge.length ? "blocked" : "clean", model };
  write(locations(deps).review(target), { review, binding: ctx.digest, reviewDigest: digest(review) } satisfies BoundReview);
  return review;
}
