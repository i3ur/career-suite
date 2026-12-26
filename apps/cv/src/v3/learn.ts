import { learnNorm, learnProposalId, type LearnProposal, type v3 } from "@career/core";
import { GapError } from "@career/gap-checker";
import type { DraftDeps } from "../draft.ts";
import type { LearnResponse } from "../view.ts";
import { allLines } from "./draft.ts";
import { resolves, supportDigest } from "./evidence.ts";
import { approvedRevision, savedVersions } from "./history.ts";
import { activeWordings, wordingBatch, type WordingProposal } from "./material.ts";
import { children, citationKey, digest, keyCitation, locations, read, write } from "./store.ts";

/**
 * Learn from sent CVs: a line you reworded the same way on two sent CVs,
 * proposed as an approved Wording for later CVs. The bank never changes.
 */
function proposals(bank: v3.Snapshot, deps: DraftDeps) {
  const loc = locations(deps);
  const declined = new Set(read<string[]>(loc.declines) ?? []);
  const wordings = activeWordings(bank, deps);
  const suggestions = new Map<string, { proposal: LearnProposal; wording: WordingProposal }>();
  for (const entry of children(loc.root)) {
    if (!entry.isDirectory() || !/^(JOB|SETUP)-[A-Z0-9-]+$/.test(entry.name)) continue;
    for (const version of savedVersions(entry.name, deps)) {
      if (!version.sent) continue;
      const historical = approvedRevision(entry.name, version.revision, deps);
      for (const line of allLines(version.draft)) {
        const section = ({ role: "experience", skills: "skills", project: "projects" } as const)[line.section as "role" | "skills" | "project"];
        if (!section || !line.claims.length || version.accepted.some(f => f.at === line.at)) continue;
        const project = section === "projects" ? version.draft.projects?.[Number(line.at.split(".")[1])]?.claims
          ?.find(key => /^PROJECT-.*\.name$/.test(key))?.split(".")[0] : undefined;
        if (section === "projects" && !project) continue;
        const keys = [...line.claims].sort();
        const existing = wordings.filter(w => digest(w.citations.map(citationKey).sort()) === digest(keys));
        if (existing.some(w => learnNorm(w.text) === learnNorm(line.text))) continue;
        let support: string;
        try { support = supportDigest(bank, resolves(bank, keys)); } catch { continue; }
        const snapshot = keys.flatMap(key => historical.historical.evidence.find(f => citationKey(f.citation) === key) ?? []);
        if (digest(snapshot) !== support) continue;
        const claim = keys.join(" ");
        const id = learnProposalId(claim, line.text);
        if (declined.has(id)) continue;
        const prior = suggestions.get(id);
        if (prior) {
          if (!prior.proposal.sources.includes(entry.name)) prior.proposal.sources.push(entry.name);
          continue;
        }
        suggestions.set(id, {
          proposal: { id, claim, current: existing[0]?.text ?? "", value: line.text,
            sources: [entry.name] },
          wording: { id: "WORDING-" + id.toUpperCase(), text: line.text, citations: keys.map(keyCitation),
            roleTags: existing[0]?.roleTags ?? [], section, project, ...(section === "experience" && { role: line.at.split(".")[1] }) },
        });
      }
    }
  }
  return [...suggestions.values()].filter(r => r.proposal.sources.length >= 2);
}

export function listLearn(deps: DraftDeps): LearnResponse {
  return { proposals: proposals(deps.readBank(), deps).map(r => r.proposal) };
}

/** Accepts or declines one open proposal; returns the proposals left and what changed. */
export function decideLearn(id: string, decision: "accept" | "decline", deps: DraftDeps): LearnResponse {
  const bank = deps.readBank();
  const found = proposals(bank, deps).find(r => r.proposal.id === id);
  if (!found) throw new GapError("The Learn proposal or its evidence changed. Reload the proposals.", 409);
  if (decision === "decline") {
    const path = locations(deps).declines;
    const previous = read<string[]>(path);
    write(path, [...new Set([...(previous ?? []), id])], { previous });
  } else {
    const preview = wordingBatch([found.wording], bank, deps);
    if (!("token" in preview)) throw new Error("Missing Wording preview");
    wordingBatch([found.wording], bank, deps, preview.token);
  }
  return { ...listLearn(deps), done: decision === "decline" ? "Declined " + id : "Approved Wording " + id };
}
