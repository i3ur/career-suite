/**
 * Roadmap 1.4's check: a draft for a real job cites the same entities as
 * Career Tracker's. Builds this app's draft for a saved job's fit and Career
 * Tracker's draft from the same fit (`tracker_draft.py`), then compares what
 * each section cites.
 *
 *   npm run cv:compare -- <JOB-id> [--relocation] [--career-tracker DIR] [--python BIN]
 *
 * Defaults: ~/work/career-tracker, its .venv's python. Writes nothing in the
 * data folder. Not part of `npm run check`: it needs Career Tracker and the real data.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildDraft, cvEligible, readFit, readJob, resolveDataRoot, v2, type CvDraft } from "@career/core";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    relocation: { type: "boolean", default: false },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
    python: { type: "string" },
  },
});
const jobId = positionals[0];
if (!jobId) {
  console.error("usage: npm run cv:compare -- <JOB-id> [--relocation]");
  process.exit(2);
}
const root = resolveDataRoot();
const job = readJob(jobId, join(root, "jobs"));
const fit = readFit(jobId, join(root, "fits"));
if (!job || !fit) {
  console.error(`${jobId}: ${job ? "not checked yet (no fit)" : "no saved job"}`);
  process.exit(2);
}
const bankDir = join(root, "bank");
const bank = v2.readBankV2(bankDir);
const draft = buildDraft({ bank, fit, requirements: job.requirements, relocation: values.relocation, today: "2026-01-01" });

const ct = values["career-tracker"]!;
const venvPython = join(ct, ".venv", "bin", "python");
const python = values.python ?? (existsSync(venvPython) ? venvPython : "python3");
const work = mkdtempSync(join(tmpdir(), "cv-compare-"));
const input = join(work, "input.json");
writeFileSync(
  input,
  JSON.stringify({ posting: job.posting, relocation: values.relocation, requirements: job.requirements ?? [], lines: fit.lines }),
);
const script = join(dirname(fileURLToPath(import.meta.url)), "tracker_draft.py");
const tracker: { evidence: Record<string, string[]>; output: string; skipped: string[] } = JSON.parse(
  execFileSync(python, [script, join(ct, "tools"), bankDir, input, work], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
);

/** Career Tracker's role anchor: ROLE-ACME-2024 -> exp-acme. */
const anchor = (roleId: string) => `exp-${roleId.split("-").slice(1, -1).join("-").toLowerCase()}`;
const eligible = cvEligible(bank);
const tagged = (tag: string) => (ids: string[]) => ids.filter((id) => eligible.get(id)?.role_tags?.includes(tag));

function ours(d: CvDraft): Record<string, string[]> {
  const header = d.header.flatMap((l) => l.claims);
  const map: Record<string, string[]> = {
    identity: tagged("identity")(header),
    contact: tagged("contact")(header),
    summary: d.summary.flatMap((l) => l.claims),
    skills: d.skills.flatMap((l) => l.claims),
  };
  for (const r of d.roles) map[anchor(r.role)] = [...r.claims, ...r.bullets.flatMap((l) => l.claims)];
  map.education = d.education.flatMap((l) => l.claims);
  map.languages = d.languages.flatMap((l) => l.claims);
  return map;
}

const mine = ours(draft);
const sections = [...new Set([...Object.keys(tracker.evidence), ...Object.keys(mine)])];
const set = (ids: string[] | undefined) => new Set(ids ?? []);
let differences = 0;
console.log(`${jobId}: fit checked ${fit.checked}, ${fit.lines.length} lines; relocation ${values.relocation}`);
for (const s of sections) {
  const a = set(mine[s]);
  const b = set(tracker.evidence[s]);
  const onlyMine = [...a].filter((id) => !b.has(id));
  const onlyTracker = [...b].filter((id) => !a.has(id));
  const same = !onlyMine.length && !onlyTracker.length;
  if (!same) differences++;
  console.log(`  ${same ? "same" : "DIFF"}  ${s}: ${a.size} cited${same ? "" : ` (only here: ${onlyMine.join(" ") || "-"}; only Career Tracker: ${onlyTracker.join(" ") || "-"})`}`);
}
const all = (m: Record<string, string[]>) => new Set(Object.values(m).flat());
const total = all(mine);
const totalTracker = all(tracker.evidence);
const sameOverall = total.size === totalTracker.size && [...total].every((id) => totalTracker.has(id));
console.log(`  ${sameOverall ? "same" : "DIFF"}  all entities: ${total.size} here, ${totalTracker.size} in Career Tracker`);
if (tracker.skipped.length) console.log(`  note: the fit cites Claims Career Tracker can't print: ${[...new Set(tracker.skipped)].join(" ")}`);
process.exit(differences || !sameOverall ? 1 : 0);
