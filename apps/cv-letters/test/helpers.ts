import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { v2, type Fit, type Job } from "@career/core";
import { checkCitations, type GapBank } from "@career/gap-checker";
import { handleCvApi, type CvDeps } from "../src/api.ts";
import { RenderError, type Renderer, type RenderRequest } from "../src/export.ts";
import { linesToJudge } from "../src/judge.ts";

/** Shared test data: a synthetic bank, job and fit, and the CV app's deps over a temp data folder. */

export const bank: GapBank = {
  claims: [
    { id: "CLM-GO-01", statement: "Used Go at Acme.", wording: ["Wrote Go services"] },
    { id: "CLM-AWS-01", statement: "Took an AWS course.", wording: [] },
  ],
  roles: [],
};

/** The same Claims as Bank v2, for drafting: a name, one Role with its title, and the Go Claim on it. */
export function entity(id: string, kind: string, fields: Record<string, string | string[]>): v2.Entity {
  return { id, kind, fields, body: "", file: `${kind}s/${id}.md`, text: "" };
}
export const approved = (statement: string, wording: string[]) => ({ statement, wording, approved: v2.approvalHash(statement, wording) });
export const bankV2 = new v2.BankV2("/bank", undefined, [
  entity("ROLE-ACME-2020", "role", { employer: "Acme", title: "Lead", start: "2020-01", end: "present" }),
  entity("CLM-PROFILE-NAME-01", "claim", { ...approved("Name.", ["Ada Example"]), visibility: "public_cv", role_tags: ["identity"] }),
  entity("CLM-ACME-TITLE-01", "claim", { ...approved("Title.", ["Lead, Acme"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-GO-01", "claim", { ...approved("Used Go at Acme.", ["Wrote Go services"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-AWS-01", "claim", { statement: "Took an AWS course.", visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
], []);

export const job: Job = {
  id: "JOB-ACME-LEAD",
  title: "Lead",
  company: "Acme",
  saved: "2026-11-17",
  posting: "Lead at Acme. You know Go, AWS and Kubernetes, and you have led teams before.",
  requirements: [
    { id: "R1", requirement: "Go", need: "must" },
    { id: "R2", requirement: "AWS", need: "nice" },
    { id: "R3", requirement: "Kubernetes", need: "must" },
    { id: "R4", requirement: "Leading teams", need: "must" },
  ],
};

export const fit: Fit = {
  id: "FIT-ACME-LEAD",
  job: job.id,
  checked: "2026-11-17",
  model: "claude-sonnet-5-5",
  summary: "Some fit.",
  lines: [
    { ref: "R1", verdict: "strong", claims: ["CLM-GO-01"], reasoning: "You wrote Go services." },
    { ref: "R2", verdict: "partial", claims: ["CLM-AWS-01", "CLM-GONE-01"], reasoning: "A course only." },
    { ref: "R3", verdict: "gap", claims: [], reasoning: "No claim." },
  ],
};

export function deps(): CvDeps {
  const root = mkdtempSync(join(tmpdir(), "cv-api-"));
  return {
    loadBank: () => bank,
    generate: async (b, _posting, model, list) =>
      ({
        ...checkCitations(
          {
            postingFound: true,
            fewRequirements: false,
            context: [],
            summary: "Checked.",
            requirements: (list ?? []).map((f) => ({
              requirement: f.requirement,
              kind: f.kind,
              verdict: f.id === "R1" ? ("strong" as const) : ("gap" as const),
              reasoning: `Line ${f.id}.`,
              claimIds: f.id === "R1" ? ["CLM-GO-01"] : [],
            })),
          },
          b,
        ),
        model,
      }),
    fetchUrl: async () => {
      throw new Error("no fetch in tests");
    },
    readFile: async () => {
      throw new Error("no files in tests");
    },
    jobsDir: () => join(root, "jobs"),
    gapsDir: () => join(root, "gaps"),
    fitsDir: () => join(root, "fits"),
    cvsDir: () => join(root, "cvs"),
    lettersDir: () => join(root, "letters"),
    motivationsDir: () => join(root, "motivations"),
    applicationsDir: () => join(root, "applications"),
    readBank: () => bankV2,
    today: () => "2026-11-18",
    renderer: fakeRenderer([]),
    // Keeps what the draft builder made: tests of the writer pass their own fake.
    summaryWriter: async ({ draft }) => ({
      headline: draft.headline,
      descriptor: draft.descriptor,
      summary: draft.summary.map((l) => ({ text: l.text, cites: l.claims })),
      model: "fake",
    }),
    // Flags every line in your own words that says "led".
    judge: async (draft, b) => {
      const lines = linesToJudge(draft, b);
      const own = lines.filter((l) => l.text.includes("led"));
      return { findings: own.map((l) => ({ at: l.at, text: l.text, reason: "Adds 'led'." })), judged: lines.length, model: "fake" };
    },
  };
}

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
    renderLetter: async (r) => {
      seen.push({ ...r, template: "letter" });
      const text = readFileSync(r.input, "utf8");
      writeFileSync(r.docx, `docx ${text}`);
      writeFileSync(r.pdf, `pdf ${text}`);
    },
  };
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

