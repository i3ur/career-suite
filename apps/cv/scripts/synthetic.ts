import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { v3, writeJob } from "@career/core";
import { checkCitations, checkSavedJob } from "@career/gap-checker";
import { defaultCvDeps, type CvDeps } from "../src/api.ts";
import { draftEdit } from "../src/cli.ts";
import { createDraft, saveDraft } from "../src/draft.ts";
import { wordingBatch } from "../src/v3/material.ts";

/**
 * A new temporary data folder with the synthetic sample bank, one approved
 * Wording, one checked job and its CV draft: what the model evals run on.
 * Points this process at it, so nothing reads or writes the real data folder.
 */
export async function syntheticCv() {
  const root = mkdtempSync(join(tmpdir(), "career-cv-eval-"));
  process.env.CAREER_DATA = root;
  delete process.env.BANK_PATH;
  process.env.MODEL_LOG = "0";
  const path = join(root, "bank");
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank"), path, { recursive: true });
  const bank = v3.readBankV3(path);
  const contribution = "CONTRIBUTION-RETRY-REVIEW";
  const role = "ROLE-ACME-2024";
  const wording = "Reviewed duplicate dispatches and recommended a unique key for each request.";
  const deps: CvDeps = {
    ...defaultCvDeps,
    generate: async (bank) => {
      const fact = bank.facts.find((f) => f.citation.id === contribution && f.external.field === "body");
      if (!fact) throw new Error("Synthetic Contribution missing");
      return checkCitations({ postingFound: true, summary: "Review and advise", fewRequirements: true, context: [],
        requirements: [{ requirement: "Review retry policies.", kind: "must", reasoning: "Relevant review.",
          verdict: "strong", claimIds: [fact.label] }] }, bank);
    },
  };
  const items = [{ id: "WORDING-DISPATCH-REVIEW", text: wording, section: "experience", role, citations: [{ id: contribution }] }];
  const preview = wordingBatch(items, bank, deps);
  if (!("token" in preview)) throw new Error("Missing Wording preview");
  wordingBatch(items, bank, deps, preview.token);
  const job = "JOB-PARCEL-SYSTEMS";
  writeJob({ id: job, title: "Software Consultant", company: "Northwind",
    posting: "Northwind needs a software consultant to review retry policies and recommend changes to its parcel dispatch service.",
    requirements: [{ id: "R1", requirement: "Review retry policies.", need: "must" }], saved: deps.today() }, deps.jobsDir());
  await checkSavedJob({ job }, deps);
  /** Saves the draft with one line under the role; returns the new revision. */
  const setLine = (text: string) => {
    const view = saveDraft(job, { ...edit, draft: { ...edit.draft, roles: { [role]: [{ text, claims: [contribution] }] } } }, deps);
    edit = draftEdit(view);
    return view.draft.revision;
  };
  let edit = draftEdit(await createDraft(job, { skeleton: true }, deps));
  setLine(wording);
  return { root, deps, job, setLine };
}
