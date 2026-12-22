import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { v3, writeJob } from "@career/core";
import { checkSavedJob, checkCitations, isStructuredModel } from "@career/gap-checker";
import { defaultCvDeps } from "../src/api.ts";
import { draftEdit } from "../src/cli.ts";
import { runCritique } from "../src/critique-run.ts";
import { createDraft, rewriteSummary, saveDraft } from "../src/draft.ts";
import { exportSavedDraft } from "../src/export.ts";
import { approveRevision, markSent, versionDownload } from "../src/lifecycle.ts";
import { reviewSavedDraft } from "../src/review.ts";
import { historicalV3 } from "../src/v3/history.ts";
import { setupPreview, wordingBatch } from "../src/v3/material.ts";

/** Every invocation has its own synthetic root, including model configuration. */
export async function rehearse({ phase = "all", model, checker }: { phase?: string; model: string; checker?: string }) {
  if (!isStructuredModel(model)) throw new Error("Choose a supported CV model.");
  const root = mkdtempSync(join(tmpdir(), "career-cv-rehearsal-"));
  process.env.CAREER_DATA = root;
  delete process.env.BANK_PATH;
  process.env.MODEL_LOG = "0";
  const path = join(root, "bank");
  cpSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v3"), path, { recursive: true });
  const bank = () => v3.readBankV3(path);
  const change = (input: unknown) => v3.applyProposal(path, input, v3.previewProposal(path, input).token, true);
  const person = v3.unstamped(bank().knowledge.get("PERSON"));
  person.frontmatter.disclosure = { default: "private", fields: { name: "public", "languages.english.name": "public" } };
  change({ update: [person] });
  const contribution = { id: "CONTRIBUTION-RETRY-REVIEW" };
  const role = "ROLE-ACME-2024";
  const wording = "Reviewed duplicate dispatches and recommended a unique key for each request.";
  const items = [{ id: "WORDING-DISPATCH-REVIEW", text: wording, section: "experience", role, citations: [contribution] }];
  const deps = { ...defaultCvDeps, generate: async (bank: Awaited<ReturnType<typeof defaultCvDeps.loadBank>>) => {
    const fact = bank.facts?.find(f => f.citation.id === contribution.id && f.external.field === "body");
    if (!fact) throw new Error("Synthetic Contribution missing");
    return checkCitations({ postingFound: true, summary: "Review and advise", fewRequirements: true, context: [],
      requirements: [{ requirement: "Review retry policies.", kind: "must", reasoning: "Relevant review.",
        verdict: "strong", claimIds: [fact.label] }] }, bank);
  } };
  console.log("Synthetic CV root " + root);
  const wordings = wordingBatch(items, bank(), deps);
  if (!("token" in wordings)) throw new Error("Missing Wording preview");
  wordingBatch(items, bank(), deps, wordings.token);
  const job = { id: "JOB-PARCEL-SYSTEMS", title: "Software Consultant", company: "Northwind",
    posting: "Northwind needs a software consultant to review retry policies and recommend changes to its parcel dispatch service.",
    requirements: [{ id: "R1", requirement: "Review retry policies.", need: "must" as const }], saved: deps.today() };
  writeJob(job, deps.jobsDir());
  await checkSavedJob({ job: job.id }, deps);
  const draft = await createDraft(job.id, { skeleton: true }, deps);
  const edit = draftEdit(draft);
  edit.draft.roles[role] = [{ text: wording, claims: [contribution.id] }];
  let view = saveDraft(job.id, edit, deps);
  if (phase === "review") {
    const cases = [
      { kind: "code", expected: "number", text: "Reviewed 200 dispatches." },
      { kind: "judge", expected: "adds", text: "Implemented request keys in the customer's production service." },
      { kind: "judge", expected: "supports", text: "Investigated repeated dispatches and recommended per-request keys." },
    ].filter(test => !checker || test.kind === checker);
    for (const test of cases) {
      const edit = draftEdit(view);
      edit.draft.roles[role] = [{ text: test.text, claims: [contribution.id] }];
      view = saveDraft(job.id, edit, deps);
      const result = await reviewSavedDraft(job.id, { model, revision: view.draft.revision }, deps);
      const actual = result.code[0]?.code ?? (result.judge.length ? "adds" : "supports");
      console.log(JSON.stringify({ ...test, actual, model: result.model, findings: result.judge }));
      if (test.expected !== actual) process.exitCode = 1;
    }
    return;
  }
  if (phase === "critique") {
    const result = await runCritique({ target: job.id, model });
    console.log(JSON.stringify({ score: result.critique.score, rules: result.critique.rules.length, report: result.out }));
    return;
  }
  view = await rewriteSummary(job.id, { revision: view.draft.revision, model }, deps);
  console.log(JSON.stringify({ target: job.id, summary: view.draft.summary, headline: view.draft.headline }));
  let review = await reviewSavedDraft(job.id, { revision: view.draft.revision, model }, deps);
  if (review.code.length || review.judge.length) {
    console.log(JSON.stringify({ initialReview: review, action: "Narrowed the synthetic Summary to the approved wording and Role title." }));
    const edit = draftEdit(view);
    edit.draft.headline = "Software Consultant";
    edit.draft.headlineCitations = [role + ".title"];
    edit.draft.descriptor = "";
    edit.draft.descriptorCitations = [];
    edit.draft.summary = [{ text: wording, claims: [contribution.id] }];
    view = saveDraft(job.id, edit, deps);
    review = await reviewSavedDraft(job.id, { revision: view.draft.revision, model }, deps);
    if (review.code.length || review.judge.length) throw new Error("The edited synthetic Summary did not pass Review: " + JSON.stringify(review));
  }
  if (phase === "summary") return;
  const setup = { id: "SETUP-CONSULTING", title: "Software consulting", headline: "Software Consultant",
    headlineCitations: [{ id: role, path: "title" }], wordings: ["WORDING-DISPATCH-REVIEW"] };
  const preview = setupPreview(setup, bank(), deps);
  if (!("token" in preview)) throw new Error("Missing Setup preview");
  setupPreview(setup, bank(), deps, preview.token);
  await createDraft(setup.id, {}, deps);
  await reviewSavedDraft(setup.id, { revision: 1, model }, deps);
  for (const [target, revision] of [[job.id, view.draft.revision], [setup.id, 1]] as const) {
    await approveRevision(target, { revision, template: "ats" }, deps);
    await exportSavedDraft(target, { revision, template: "ats" }, deps);
    const sent = markSent(target, { revision }, deps);
    const saved = versionDownload(target, revision, "pdf", deps);
    const evidence = historicalV3(target, revision, deps);
    console.log(JSON.stringify({ target, revision, sent: sent.sent, bytes: readFileSync(saved.path).length,
      pdf: saved.path, evidenceDigest: evidence.digest }));
  }
}

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({ options: {
    phase: { type: "string", default: "all" }, model: { type: "string", default: "claude-sonnet-5-5" },
  } });
  await rehearse(values);
}
