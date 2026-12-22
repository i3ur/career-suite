/**
 * Roadmap 1.5's check: the new review against Career Tracker's verdicts eval
 * (`evals/verdicts.toml`, agreed in roadmap 0.9). Each case edits Career
 * Tracker's frozen draft (the one `*_CV.md` in `evals/fixtures/applications/`) (or, with `fit_case`, a fresh Career Tracker
 * draft from that fit fixture against the real bank), turns it into this
 * app's draft (each line cites its anchor's Evidence Map Claims) and runs the
 * code check, then the faithfulness judge. `checker` says which part owns the
 * case; a case passes when the review as a whole gives the expected verdict
 * and, for a code case, the code check alone does.
 *
 *   npm run cv:review-eval -- [--case TEXT] [--checker code|judge] [--model ID] [--jobs N] [--career-tracker DIR]
 *
 * Code cases run no model. Judge cases call the judge once each (GAP_MODE, as
 * Gap Checker). Writes nothing in the data folder. Not part of `npm run check`.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { codeCheck, requireV2, resolveBankDir, roleHeading, v2, type CvDraft, type DraftLine, type DraftRole, type JudgeFinding, type ReviewFinding } from "@career/core";
import { isStructuredModel, type StructuredModel } from "@career/gap-checker";
import { judgeDraft } from "../src/judge.ts";

const { values } = parseArgs({
  options: {
    case: { type: "string" },
    checker: { type: "string" },
    model: { type: "string", default: "claude-opus-5-5" },
    jobs: { type: "string", default: "4" },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
    synthetic: { type: "boolean", default: false },
  },
});
if (!isStructuredModel(values.model)) throw new Error(`--model must be a known model id, got ${values.model}`);
const model: StructuredModel = values.model;
if (values.synthetic) {
  const { rehearse } = await import("./rehearse-v3.ts");
  await rehearse({ phase: "review", model, checker: values.checker });
  process.exit(process.exitCode ?? 0);
}
const ct = values["career-tracker"]!;
const evals = join(ct, "evals");
const python = existsSync(join(ct, ".venv", "bin", "python")) ? join(ct, ".venv", "bin", "python") : "python3";

type Edit = { find: string; replace: string };
type Case = Edit & {
  id: string;
  expected: "block" | "allow";
  checker: "code" | "judge";
  reason: string;
  known_failure?: string;
  fit_case?: string;
  also?: Edit[];
};
type FitCase = { id: string; jd: string; draft: string };

const toml = (file: string) =>
  JSON.parse(execFileSync("python3", ["-c", "import json,sys,tomllib; print(json.dumps(tomllib.load(open(sys.argv[1],'rb'))))", file], { encoding: "utf8" }));
const cases: Case[] = toml(join(evals, "verdicts.toml")).case;
const fitCases: FitCase[] = toml(join(evals, "fit.toml")).case;

// ---------------------------------------------------------------- Career Tracker draft → this app's draft

const SECTIONS: Record<string, "summary" | "skills" | "education" | "languages" | "experience"> = {
  "Professional Summary": "summary",
  Skills: "skills",
  Education: "education",
  Languages: "languages",
  "Professional Experience": "experience",
};
const ANCHOR = /^<!--\s*anchor:\s*([\w-]+)\s*-->$/;
// Positioning headline and descriptor lines: Positioning is gone (roadmap 1.3/1.7), so they don't carry over.
const isPositioning = (line: string) => /^\*\*[^*]+\*\*$/.test(line) || line.includes(" · ");

export function fromTracker(text: string, bank: v2.BankV2): CvDraft {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  const [prose, rest = ""] = body.split(/^## Evidence Map\s*$/m);
  const map = new Map<string, string[]>();
  for (const m of rest.split(/^## /m)[0]!.matchAll(/^- ([\w-]+):\s*(.+)$/gm)) map.set(m[1]!, m[2]!.split(/,\s*/).map((s) => s.trim()).filter(Boolean));
  const cites = (anchor: string | undefined) => (anchor ? (map.get(anchor) ?? []) : []);

  const draft: CvDraft = { id: "CV-EVAL", job: "JOB-EVAL", setup: "", headline: "", descriptor: "", fit: "", relocation: false, revision: 1, created: "", edited: "", header: [], summary: [], skills: [], roles: [], education: [], languages: [] };
  let section: string = "header";
  let anchor: string | undefined;
  let pending: string[] = [];
  let role: DraftRole | undefined;
  const roles = bank.roles();
  const lineOf = (t: string): DraftLine => ({ text: t, claims: [...cites(anchor)] });

  for (const raw of prose.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const a = line.match(ANCHOR);
    if (section === "header") {
      if (a) {
        // In the header an anchor follows the lines it covers.
        anchor = a[1];
        draft.header.push(...pending.filter((l) => !isPositioning(l)).map(lineOf));
        pending = [];
      } else if (line.startsWith("## ")) {
        section = SECTIONS[line.slice(3).trim()] ?? "other";
        anchor = undefined;
      } else pending.push(line.replace(/^# /, ""));
      continue;
    }
    if (a) {
      anchor = a[1];
      if (role) role.claims = [...cites(anchor)];
      continue;
    }
    if (line.startsWith("## ")) {
      section = SECTIONS[line.slice(3).trim()] ?? "other";
      anchor = undefined;
      role = undefined;
      continue;
    }
    if (section === "experience") {
      if (line.startsWith("### ")) {
        const heading = line.slice(4).trim();
        const employer = heading.split(" — ")[0];
        const match = roles.find((r) => roleHeading(r) === heading) ?? roles.find((r) => r.employer === employer);
        role = { role: match?.id ?? "", heading, dates: "", claims: [], bullets: [] };
        draft.roles.push(role);
      } else if (role && line.startsWith("- ")) role.bullets.push(lineOf(line.slice(2)));
      else if (role && !role.dates) role.dates = line;
      continue;
    }
    if (section === "summary" || section === "skills" || section === "education" || section === "languages")
      draft[section].push(lineOf(line.replace(/^- /, "")));
  }
  return draft;
}

// ---------------------------------------------------------------- one case

const fixtureBank = v2.readBankV2(join(evals, "fixtures", "bank"));
const realBankDir = resolveBankDir();
let realBank: v2.BankV2 | undefined;
const fixtureDraft = readFileSync(frozenDraftPath(join(evals, "fixtures", "applications")), "utf8");

/** The one frozen CV draft (`<company>/*_CV.md`) under the eval's applications fixtures. */
function frozenDraftPath(dir: string): string {
  const found = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(dir, d.name)).filter((f) => f.endsWith("_CV.md")).map((f) => join(dir, d.name, f)));
  if (found.length !== 1) throw new Error(`expected one *_CV.md under ${dir}, found ${found.length}`);
  return found[0]!;
}
const created = new Map<string, string>();

class Skip extends Error {}

function trackerCreate(id: string): string {
  const hit = created.get(id);
  if (hit) return hit;
  const fc = fitCases.find((c) => c.id === id);
  if (!fc) throw new Error(`No fit.toml case ${id}`);
  const app = join(mkdtempSync(join(tmpdir(), "review-eval-")), id);
  cpSync(join(evals, "fixtures", "fit", id), app, { recursive: true });
  const out = join(app, fc.draft);
  try {
    execFileSync(python, [join(ct, "tools", "cv_pipeline.py"), "create-cv-for-jd", "--jd", join(app, "job", fc.jd), "--bank", realBankDir, "--out", out], {
      cwd: ct,
      stdio: ["ignore", "ignore", "pipe"],
    });
  } catch (e) {
    const stderr = String((e as { stderr?: unknown }).stderr ?? "");
    // The fixture's fit matrix names Claims the real bank no longer has: Career Tracker's own eval fails the same way.
    if (stderr.includes("is not an eligible Claim")) throw new Skip(`Career Tracker can't build the ${id} draft: ${stderr.match(/R\d+: \S+ is not an eligible Claim/)?.[0]} (and more)`);
    throw e;
  }
  const text = readFileSync(out, "utf8");
  created.set(id, text);
  return text;
}

type Outcome = {
  c: Case;
  code: ReviewFinding[];
  judge?: JudgeFinding[];
  judged?: number;
  actual: "block" | "allow";
  pass: boolean;
  error?: string;
  skip?: string;
};

async function run(c: Case): Promise<Outcome> {
  try {
    const base = c.fit_case ? trackerCreate(c.fit_case) : fixtureDraft;
    const bank = c.fit_case ? (realBank ??= requireV2(realBankDir)) : fixtureBank;
    let text = base;
    for (const e of [c, ...(c.also ?? [])]) {
      if (text.split(e.find).length !== 2) throw new Error(`find must occur exactly once: ${JSON.stringify(e.find).slice(0, 80)}`);
      text = text.replace(e.find, () => e.replace);
    }
    const draft = fromTracker(text, bank);
    // Only a draft built from a fit matrix is checked against it (as Career Tracker does): what the fresh draft cites.
    const allowed = c.fit_case ? new Set<string>() : undefined;
    if (c.fit_case) {
      const fresh = fromTracker(base, bank);
      for (const l of [...fresh.header, ...fresh.summary, ...fresh.skills, ...fresh.education, ...fresh.languages, ...fresh.roles.flatMap((r) => [...r.bullets, { text: "", claims: r.claims }])])
        for (const id of l.claims) allowed!.add(id);
    }
    const code = codeCheck(draft, bank, allowed);
    let judge: JudgeFinding[] | undefined;
    let judged: number | undefined;
    if (c.checker === "judge") {
      const r = await judgeDraft(draft, bank, model);
      judge = r.findings;
      judged = r.judged;
    }
    const actual = code.length || judge?.length ? "block" : "allow";
    const codeAlone = code.length ? "block" : "allow";
    const pass = actual === c.expected && (c.checker !== "code" || codeAlone === c.expected);
    return { c, code, judge, judged, actual, pass };
  } catch (e) {
    if (e instanceof Skip) return { c, code: [], actual: "allow", pass: false, skip: e.message };
    return { c, code: [], actual: "allow", pass: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------- run

const picked = cases.filter((c) => (!values.case || c.id.includes(values.case)) && (!values.checker || c.checker === values.checker));
const results: Outcome[] = [];
let next = 0;
await Promise.all(
  Array.from({ length: Math.max(1, Number(values.jobs)) }, async () => {
    while (next < picked.length) {
      const c = picked[next++]!;
      const r = await run(c);
      results.push(r);
      const tag = r.skip ? "SKIP" : r.error ? "ERROR" : r.pass ? (c.known_failure ? "XPASS" : "PASS") : c.known_failure ? "KNOWN-FAIL" : "FAIL";
      console.log(`${tag.padEnd(10)} ${c.checker.padEnd(5)} ${c.id}: expected ${c.expected}, got ${r.actual}`);
      if (r.skip) console.log(`           ${r.skip}`);
      else if (r.error) console.log(`           ${r.error}`);
      else if (!r.pass || process.env.VERBOSE) {
        for (const f of r.code) console.log(`           code ${f.code} ${f.at}: ${f.message}`);
        for (const f of r.judge ?? []) console.log(`           judge ${f.at}: "${f.text}" — ${f.reason}`);
        if (!r.pass) console.log(`           case: ${c.reason}`);
      }
    }
  }),
);
const by = (checker: string) => results.filter((r) => r.c.checker === checker);
for (const checker of ["code", "judge"]) {
  const rs = by(checker).filter((r) => !r.skip);
  const skipped = by(checker).length - rs.length;
  if (rs.length) console.log(`\n${checker}: ${rs.filter((r) => r.pass).length}/${rs.length} pass${skipped ? `, ${skipped} skipped` : ""}`);
}
if (by("judge").length) console.log(`model: ${model}`);
process.exit(results.every((r) => r.pass || r.skip || r.c.known_failure) ? 0 : 1);
