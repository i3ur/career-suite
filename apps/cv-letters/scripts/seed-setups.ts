/**
 * Roadmap 1.7, run once: turns Career Tracker's three generic CVs
 * (`create-generic-cv`, built with the default Positioning profile) into
 * setups in cvs/setups/, then checks that a generic draft from each setup
 * cites the same entities as Career Tracker's.
 *
 *   npx tsx apps/cv-letters/scripts/seed-setups.ts [--write] [--career-tracker DIR]
 *
 * Without --write it only compares. Role headings are left out of the
 * comparison: Career Tracker's generic Evidence Map doesn't list them.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildDraft, cvEligible, cvsDir, resolveDataRoot, v2, writeSetup, type CvSetup } from "@career/core";

const { values } = parseArgs({
  options: {
    write: { type: "boolean", default: false },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
  },
});
const ct = values["career-tracker"]!;
const python = existsSync(join(ct, ".venv", "bin", "python")) ? join(ct, ".venv", "bin", "python") : "python3";
const bankDir = join(resolveDataRoot(), "bank");
const bank = v2.readBankV2(bankDir);
const eligible = cvEligible(bank);
type Target = { position: string; headline: string; descriptor: string; evidence: Record<string, string[]> };
const targets: Target[] = JSON.parse(
  execFileSync(python, [join(dirname(fileURLToPath(import.meta.url)), "tracker_generic.py"), join(ct, "tools"), bankDir], { encoding: "utf8", maxBuffer: 1 << 26 }),
);

const IDS: Record<string, { id: string; title: string; default?: boolean }> = {
  "Staff/Senior Software Engineer": { id: "SETUP-SOFTWARE-ENGINEER", title: "Staff/Senior Software Engineer", default: true },
  "Staff/Senior Unity Engineer": { id: "SETUP-UNITY-ENGINEER", title: "Staff/Senior Unity Engineer" },
  "Software Engineering Consultant": { id: "SETUP-CONSULTANT", title: "Software Engineering Consultant" },
};
const PROFILE = ["identity", "contact", "education", "language"];
const isProfile = (id: string) => (eligible.get(id)?.role_tags ?? []).some((t) => PROFILE.includes(t));
const ROLE_META = /^CLM-[A-Z0-9]+-(TITLE|DATES|LOCATION)-01$/;

let failed = 0;
for (const t of targets) {
  const meta = IDS[t.position]!;
  // Profile Claims are in every CV anyway; the rest in Career Tracker's order: summary, skills, then each role.
  const claims = [...new Set(Object.values(t.evidence).flat())].filter((id) => !isProfile(id));
  const setup: CvSetup = {
    id: meta.id,
    title: meta.title,
    headline: t.headline,
    descriptor: t.descriptor,
    default: meta.default ?? false,
    claims,
    notes: `From Career Tracker's generic target "${t.position}" (create-generic-cv with the default Positioning profile POS-STAFF-TL), roadmap 1.7. Edit the Claim list to change what this CV may use.`,
  };
  const draft = buildDraft({ bank, setup, relocation: true, today: "2026-01-01", headline: setup.headline, descriptor: setup.descriptor });
  const roleMeta = new Set(draft.roles.flatMap((r) => r.claims));
  const ours = new Set(
    [...draft.header, ...draft.summary, ...draft.skills, ...draft.education, ...draft.languages, ...draft.roles.flatMap((r) => r.bullets)].flatMap((l) => l.claims),
  );
  const theirs = new Set(Object.values(t.evidence).flat().filter((id) => !(ROLE_META.test(id) && roleMeta.has(id) && !ours.has(id))));
  const onlyOurs = [...ours].filter((id) => !theirs.has(id));
  const onlyTheirs = [...theirs].filter((id) => !ours.has(id));
  const same = !onlyOurs.length && !onlyTheirs.length;
  if (!same) failed++;
  console.log(
    `${same ? "same" : "DIFF"}  ${meta.id}: ${claims.length} setup Claims; ${ours.size} entities here, ${theirs.size} in Career Tracker` +
      (same ? "" : ` (only here: ${onlyOurs.join(" ") || "-"}; only Career Tracker: ${onlyTheirs.join(" ") || "-"})`),
  );
  if (values.write) console.log(`  wrote ${writeSetup(setup, cvsDir())}`);
}
process.exit(failed ? 1 : 0);
