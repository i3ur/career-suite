import { join } from "node:path";
import { readSetups, v2, type v3 } from "@career/core";
import { GapError } from "@career/gap-checker";
import { z } from "zod";
import type { DraftDeps } from "../draft.ts";
import { exactFacts, support, supportDigest } from "./evidence.ts";
import { children, citationKey, citationSchema, digest, locations, plainLine, read, write } from "./store.ts";
import { calculateExperience, experienceRule } from "./experience.ts";

const citations = z.array(citationSchema).min(1);
/** Which CVs a Wording fits. Absent means any. This is a choice about the CV, not part of the approved text. */
const uses = z.enum(["any", "job", "none"]);
const original = z.strictObject({
  claim: z.string().regex(/^CLM-[A-Z0-9-]+$/), statement: z.string(), wordings: z.array(z.string()),
  stamp: z.string().optional(), visibility: z.string().optional(), checked: z.string().optional(),
});
const proposalSchema = z.strictObject({
  id: z.string().regex(/^WORDING-[A-Z0-9-]+$/), text: z.string().min(1), citations,
  experience: experienceRule.optional(),
  complementary: z.array(z.strictObject({ citation: citationSchema, excerpt: z.string().trim().min(1) })).optional(),
  section: z.enum(["experience", "skills", "projects", "summary"]),
  roleTags: z.array(z.string()).default([]), role: z.string().regex(/^ROLE-[A-Z0-9-]+$/).optional(),
  project: z.string().regex(/^PROJECT-[A-Z0-9-]+$/).optional(), original: original.optional(), use: uses.optional(),
});
export type WordingProposal = z.infer<typeof proposalSchema>;
type PreviewWording = WordingProposal & { calculation?: ReturnType<typeof calculateExperience>; approvalVerified?: true };
export type Wording = PreviewWording & { approved: { date: string; support: string; content: string } };
const wordingContent = (w: WordingProposal) => {
  const { approved: _approval, use: _use, ...content } = w as Wording;
  return content;
};

export function wordings(deps: DraftDeps) {
  return read<Wording[]>(locations(deps).wordings) ?? [];
}

export function activeWordings(bank: v3.Snapshot, deps: DraftDeps) {
  return wordings(deps).filter(w => {
    try {
      const facts = exactFacts(bank, w.citations);
      if (w.experience && digest(calculateExperience(w.experience, w.text, facts)) !== digest(w.calculation)) return false;
      if (!w.experience && w.calculation) return false;
      return (!w.original || w.approvalVerified === true) && w.approved.content === digest(wordingContent(w)) && w.approved.support === supportDigest(bank, facts);
    } catch { return false; }
  });
}

export function fits(wording: Wording, job: boolean) {
  return wording.use !== "none" && (job || wording.use !== "job");
}

export function setWordingUse(id: string, use: unknown, bank: v3.Snapshot, deps: DraftDeps) {
  const choice = uses.safeParse(use);
  if (!choice.success) throw new GapError("Choose any, job or none.", 400);
  if (!activeWordings(bank, deps).some(w => w.id === id)) throw new GapError("No current Wording " + id, 404);
  const file = locations(deps).wordings;
  const previous = read<Wording[]>(file)!;
  write(file, previous.map(w => w.id === id ? { ...w, use: choice.data } : w), { previous });
  return { id, use: choice.data };
}

// Extraction offers candidates. Only an explicit per-Wording mapping selects a combination.
function checkCombination(proposal: WordingProposal) {
  const { complementary, citations, original, text } = proposal;
  if (!complementary) {
    if (original && citations.length > 1)
      throw new GapError("Choose one replacement or identify the part supported by each complementary citation.", 409);
    return;
  }
  const remaining = new Set(citations.map(citationKey));
  if (!original || citations.length < 2 || complementary.length !== citations.length ||
      new Set(complementary.map(part => part.excerpt)).size !== citations.length ||
      complementary.some(part => !remaining.delete(citationKey(part.citation)) || !text.includes(part.excerpt)))
    throw new GapError("Match each selected citation once to a distinct excerpt of the original Wording.", 409);
}

export function wordingBatch(input: unknown, bank: v3.Snapshot, deps: DraftDeps, token?: unknown, archive?: v2.BankV2) {
  const parsed = z.array(proposalSchema).min(1).safeParse(input);
  if (!parsed.success) throw new GapError("Give a batch of Wordings with IDs, text, sections and citations.", 400);
  const file = locations(deps).wordings;
  const previous = read<Wording[]>(file);
  const stored = previous ?? [];
  const ids = new Set<string>();
  const proposals = parsed.data.map(proposal => {
    if (ids.has(proposal.id)) throw new GapError("A Wording appears twice in this batch.", 400);
    ids.add(proposal.id);
    if (plainLine(proposal.text) !== proposal.text) throw new GapError("Wording text must have no outer spaces.", 400);
    if (proposal.experience) {
      if (proposal.section !== "summary" || proposal.complementary || proposal.experience.asOf > deps.today().slice(0, 7))
        throw new GapError("Use a dated experience calculation for a Summary with explicit period citations.", 409);
    } else checkCombination(proposal);
    const facts = exactFacts(bank, proposal.citations);
    if (new Set(facts.map(f => citationKey(f.citation))).size !== facts.length)
      throw new GapError("A citation appears twice in this Wording.", 400);
    const proposed: PreviewWording = { ...proposal, citations: facts.map(f => f.citation) };
    if (proposal.experience) proposed.calculation = calculateExperience(proposal.experience, proposal.text, facts);
    const prior = stored.find(w => w.id === proposed.id);
    if (proposal.original) {
      const claim = archive?.claims().find(c => c.id === proposal.original!.claim);
      const index = Number(proposal.id.split("-").at(-1)) - 1;
      if (!claim || !claim.approved || claim.approved !== v2.approvalHash(claim.statement, claim.wording ?? []) ||
        digest(originalEvidence(claim)) !== digest(proposal.original) ||
        proposal.id !== "WORDING-" + claim.id.slice(4) + "-" + (index + 1) || claim.wording?.[index] !== proposal.text ||
        digest(claim.role_tags ?? []) !== digest(proposal.roleTags))
        throw new GapError("Verify the original text, tags and approval against the v2 archive with --from.", 409);
      proposed.original = originalEvidence(claim);
      proposed.approvalVerified = true;
    } else if (prior?.original) {
      proposed.original = prior.original;
      proposed.approvalVerified = prior.approvalVerified;
    }
    const possibleRoles = facts.filter(f => f.context.role.ids.length);
    if (proposed.role && (!possibleRoles.length || possibleRoles.some(f => !f.context.role.ids.includes(proposed.role!))))
      throw new GapError("The cited evidence does not support this Role.", 400);
    if (!proposed.use && prior?.use) proposed.use = prior.use;
    return { previous: prior, proposed, support: support(bank, facts), facts: supportDigest(bank, facts) };
  });
  const preview = { proposals, token: digest([bank.dir, locations(deps).root, stored, proposals]) };
  if (token === undefined) return preview;
  if (preview.token !== token) throw new GapError("The Wording preview changed. Review it again.", 409);
  const approved: Wording[] = proposals.map(({ proposed, facts }) => ({
    ...proposed, approved: { date: deps.today(), support: facts, content: digest(wordingContent(proposed)) },
  }));
  write(file, [...approved, ...stored.filter(w => !ids.has(w.id))], { previous });
  return { approved };
}

function originalEvidence(claim: ReturnType<v2.BankV2["claims"]>[number]) {
  return { claim: claim.id, statement: claim.statement, wordings: claim.wording ?? [],
    stamp: claim.approved, visibility: claim.visibility, checked: claim.checked };
}

/** Rehearsal input for the CV approval queue. The original archive is read-only. */
export function extractWordings(bank: v2.BankV2, mappings: unknown, target: v3.Snapshot) {
  const map = z.record(z.string(), z.array(citationSchema)).parse(mappings ?? {});
  return bank.claims().flatMap(claim => (claim.wording ?? []).map((text, index) => {
    const choices = map[claim.id] ?? [];
    const original = originalEvidence(claim);
    const approvalVerified = !!claim.approved && claim.approved === v2.approvalHash(claim.statement, claim.wording ?? []);
    const pending = choices.length === 0 ? "Missing replacement evidence" : choices.length > 1 ? "Review split or competing replacements" : undefined;
    let supportPreview: ReturnType<typeof support> | undefined;
    if (choices.length) {
      try { supportPreview = support(target, exactFacts(target, choices)); } catch { /* Missing replacements stay pending. */ }
    }
    return {
      proposal: {
        id: "WORDING-" + claim.id.slice(4) + "-" + (index + 1), original, text, citations: choices,
        roleTags: claim.role_tags ?? [], section: claim.type === "skill" ? "skills" : "experience",
      },
      status: !approvalVerified ? "Original approval unavailable" : pending ?? (supportPreview ? "Review v3 citations" : "Replacement unavailable"),
      approvalVerified, support: supportPreview,
    };
  }));
}

export function extractSetups(archive: string, input: unknown, deps: DraftDeps, bank: v3.Snapshot) {
  const mappings = z.record(z.string(), z.array(z.string())).parse(input ?? {});
  const available = activeWordings(bank, deps);
  return readSetups(archive).map(original => {
    const choices = original.claims.map(id => {
      const wordings = [...new Set(mappings[id] ?? [])];
      return { id, wordings, unavailable: wordings.filter(id => !available.some(w => w.id === id)) };
    });
    return {
      original,
      choices,
      pending: choices.filter(c => c.wordings.length !== 1 || c.unavailable.length).map(c => c.id),
      proposed: {
        id: original.id, title: original.title, headline: original.headline, descriptor: original.descriptor,
        headlineCitations: [], descriptorCitations: [],
        wordings: choices.flatMap(c => c.wordings.length === 1 && !c.unavailable.length ? c.wordings : []),
      },
    };
  });
}

const setupSchema = z.strictObject({
  id: z.string().regex(/^SETUP-[A-Z0-9]+(?:-[A-Z0-9]+)*$/),
  title: z.string().min(1).max(160), headline: z.string().max(160).default(""),
  descriptor: z.string().max(160).default(""), headlineCitations: z.array(citationSchema).default([]),
  descriptorCitations: z.array(citationSchema).default([]), wordings: z.array(z.string()),
});
export type Setup = z.infer<typeof setupSchema>;

export function setupFor(target: string, deps: DraftDeps) {
  if (!/^SETUP-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(target)) return undefined;
  return read<Setup>(join(locations(deps).setups, target + ".json"));
}

export function setups(deps: DraftDeps) {
  return children(locations(deps).setups)
    .filter(e => e.isFile() && e.name.endsWith(".json"))
    .map(e => setupFor(e.name.slice(0, -5), deps))
    .filter(s => s !== undefined).sort((a, b) => a.title.localeCompare(b.title));
}

export function setupPreview(input: unknown, bank: v3.Snapshot, deps: DraftDeps, token?: unknown) {
  const item = setupSchema.safeParse(input);
  if (!item.success) throw new GapError("Give a Setup ID, target title and ordered Wording IDs.", 400);
  const proposed = item.data;
  for (const text of [proposed.title, proposed.headline, proposed.descriptor]) plainLine(text, 160);
  const allowed = activeWordings(bank, deps);
  const selected = proposed.wordings.map(id => {
    const wording = allowed.find(w => w.id === id);
    if (!wording) throw new GapError("Review this Wording before adding it to a Setup: " + id, 409);
    if (!fits(wording, false)) throw new GapError("This Wording is " + (wording.use === "job" ? "for job CVs only: " : "kept out of CVs: ") + id, 409);
    return wording;
  });
  const facts = exactFacts(bank, [...proposed.headlineCitations, ...proposed.descriptorCitations]);
  const previous = setupFor(proposed.id, deps);
  const snapshot = support(bank, facts);
  const preview = { previous, proposed, selected, support: snapshot,
    token: digest([bank.dir, locations(deps).root, previous, proposed, selected, snapshot]) };
  if (token === undefined) return preview;
  if (token !== preview.token) throw new GapError("The Setup preview changed. Review it again.", 409);
  write(join(locations(deps).setups, proposed.id + ".json"), proposed, { previous });
  return { setup: proposed };
}
