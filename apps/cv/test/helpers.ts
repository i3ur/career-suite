import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { v3, type Job } from "@career/core";
import { checkCitations, defaultJobDeps, evaluationBank, loadGapBank, type GapBank, type generateStructured } from "@career/gap-checker";
import { handleCvApi, type CvDeps } from "../src/api.ts";
import { runCv, type CvCliDeps } from "../src/cli.ts";
import { RenderError, type Renderer, type RenderRequest } from "../src/export.ts";
import { wordingBatch } from "../src/v3/material.ts";

/** Shared test data: a copy of the synthetic sample bank in a temp data folder, one job, one approved Wording. */

const FIXTURES = join(import.meta.dirname, "../../../packages/core/test/fixtures");
export const SENT_CVS = join(FIXTURES, "sent-cvs");

export const date = "2026-12-18";
export const contribution = "CONTRIBUTION-RETRY-REVIEW";
export const outcome = "OUTCOME-DUPLICATE-DISPATCHES";
export const role = "ROLE-ACME-2024";
export const text = "Reviewed duplicate dispatches and recommended a unique key for each request.";
export const result = "The customer saw a fall from 18 to 3 duplicates per week after both changes.";

export const job: Job = {
  id: "JOB-ACME-LEAD",
  title: "Lead",
  company: "Acme",
  saved: "2026-11-17",
  posting: "Consultant to review distributed systems and advise on retry policies.",
  requirements: [{ id: "R1", requirement: "Review retry policies.", need: "must" }],
};

type Call = Parameters<typeof generateStructured>[0];
export type ModelCall = { model: string; effort?: string; input: Record<string, any> };

/** The CV app's deps over a new temp data folder. Fakes answer every model call and render. */
export function deps(): CvDeps & { root: string; bankDir: string; calls: ModelCall[] } {
  const root = mkdtempSync(join(tmpdir(), "cv-app-"));
  const bankDir = join(root, "bank");
  cpSync(join(FIXTURES, "sample-bank"), bankDir, { recursive: true });
  const calls: ModelCall[] = [];
  const answer = (data: Record<string, any>) => {
    // The Judge: a line that says "Implemented" claims more than the evidence.
    if (data.lines?.[0]?.id) return { lines: data.lines.map((l: { id: string; text: string }) =>
      ({ id: l.id, verdict: l.text.startsWith("Implemented") ? "adds" : "supported", reason: "Check attribution" })) };
    if (data.summary) return { summary: data.summary };
    const label = (kind: string, field: string) => data.evidence.find((e: { kind: string; field: string }) => e.kind === kind && e.field === field).label;
    return { headline: { text: "Software Consultant", cites: [label("role", "title")] },
      descriptor: { text: "", cites: [] }, summary: [{ text, cites: [label("contribution", "body")] }] };
  };
  return {
    ...defaultJobDeps,
    root, bankDir, calls,
    today: () => date,
    jobsDir: () => join(root, "jobs"),
    gapsDir: () => join(root, "gaps/v3"),
    fitsDir: () => join(root, "fits/v3"),
    cvsDir: () => join(root, "cvs"),
    applicationsDir: () => join(root, "applications"),
    readBank: () => v3.readBankV3(bankDir),
    gapBank: evaluationBank,
    loadBank: () => loadGapBank(bankDir),
    currentBank: () => loadGapBank(bankDir),
    fetchUrl: async () => { throw new Error("no fetch in tests"); },
    readFile: async () => { throw new Error("no files in tests"); },
    // The first requirement is met by the Contribution; the others are gaps.
    generate: async (bank: GapBank, _posting, model, list) => {
      const fact = bank.facts.find((f) => f.citation.id === contribution && f.external.field === "body")!;
      const requirements = (list ?? [{ requirement: "Review retry policies.", kind: "must" as const }]).map(({ requirement, kind }, i) =>
        ({ requirement, kind, reasoning: i ? "No evidence." : "Relevant review.", verdict: i ? "gap" as const : "strong" as const, claimIds: i ? [] : [fact.label] }));
      return { ...checkCitations({ postingFound: true, summary: "Review", fewRequirements: true, context: [], requirements }, bank), model };
    },
    callModel: async <S extends z.ZodType>(request: Omit<Call, "schema"> & { schema: S }) => {
      const input = JSON.parse(request.prompt);
      calls.push({ model: request.model, effort: request.effort, input });
      return { output: request.schema.parse(answer(input)), mode: "local" as const, model: request.model, usage: {} };
    },
    renderer: fakeRenderer([]),
  };
}

/** Changes the test bank as a confirmed proposal. */
export function changeBank(bankDir: string, input: unknown) {
  return v3.applyProposal(bankDir, input, v3.previewProposal(bankDir, input).token, true);
}

export function approveWordings(items: unknown[], d: CvDeps) {
  const preview = wordingBatch(items, d.readBank(), d);
  if (!("token" in preview)) throw new Error("Missing Wording preview");
  return wordingBatch(items, d.readBank(), d, preview.token);
}

export const wording = { id: "WORDING-REVIEW", text, citations: [{ id: contribution }], section: "experience" as const, role };

/** Writes the input text as both files, or fails when the input contains "FAIL". */
export function fakeRenderer(seen: RenderRequest[]): Renderer {
  return {
    templates: async () => ({ default: "ats", templates: [{ id: "ats", name: "ATS", description: "One column." }] }),
    render: async (r) => {
      seen.push(r);
      const text = readFileSync(r.input, "utf8");
      if (text.includes("FAIL")) throw new RenderError("render QA failed: too wide");
      writeFileSync(r.docx, `docx ${text}`);
      writeFileSync(r.pdf, `pdf ${text}`);
    },
  };
}

/** Runs one command, as `npm run cv -- …` would. */
export async function cv(d: CvCliDeps, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCv(argv, d, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n"), json: () => JSON.parse(out.join("\n")) };
}

export function jsonFile(value: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "cv-file-")), "edit.json");
  writeFileSync(path, JSON.stringify(value));
  return path;
}

export async function withServer<T>(d: CvDeps, run: (url: string) => Promise<T>): Promise<T> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    void handleCvApi(req, res, path, d).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}
