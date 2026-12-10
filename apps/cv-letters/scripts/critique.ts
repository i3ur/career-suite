/**
 * On-demand CV critique (roadmap 1.10): how a CV reads to a recruiter for one
 * job, rule by rule (src/critique.ts). You run it when you want a second
 * opinion; nothing in the drafting flow calls it or blocks on it.
 *
 *   npm run cv:critique -- <JOB-… | SETUP-…> [--revision N] [--model ID]
 *   npm run cv:critique -- <file.md> --posting <posting.md> [--title TEXT] [--out FILE]
 *
 * --title is the job title for the headline-level check (T1); it defaults to
 * the job's or setup's title, or the posting's first line.
 *
 * Then it checks the CV against the employer feedback doc
 * (cv-letters/cv-feedback.md, src/feedback.ts); --no-feedback skips that.
 *
 * With a job or setup id it reads the draft (or, with --revision, an approved
 * version) from the data folder and writes cvs/critiques/CRITIQUE-<id>-r<n>.md.
 * With a file it prints the report, or writes it to --out. A generic CV has
 * no posting: it is judged against the setup's title unless --posting is given.
 * The model call goes the way Gap Checker's does (GAP_MODE).
 */
import { parseArgs } from "node:util";
import { PART_NAMES, PARTS } from "../src/critique.ts";
import { runCritique } from "../src/critique-run.ts";
import { feedbackLines } from "../src/cli.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    revision: { type: "string" },
    posting: { type: "string" },
    title: { type: "string" },
    model: { type: "string" },
    out: { type: "string" },
    "no-feedback": { type: "boolean", default: false },
  },
});
const target = positionals[0];
if (!target) {
  console.error("Usage: npm run cv:critique -- <JOB-… | SETUP-… | file.md> [--revision N] [--posting FILE] [--title TEXT] [--model ID] [--out FILE] [--no-feedback]");
  process.exit(2);
}

const { critique, feedback, report, out } = await runCritique({
  target,
  revision: values.revision ? Number(values.revision) : undefined,
  posting: values.posting,
  title: values.title,
  model: values.model,
  out: values.out,
  noFeedback: values["no-feedback"],
  onStart: (cv, model) => console.error(`Critiquing ${cv} with ${model} …`),
});
if (out) {
  console.log(`Score ${critique.score}/10${critique.capped ? " (capped: spelling or grammar)" : ""}`);
  for (const part of PARTS) console.log(`- ${PART_NAMES[part]}: ${critique.scores[part]} (judge ${critique.ratings[part]})`);
  console.log("Fix first:");
  critique.fixes.forEach((f, i) => console.log(`${i + 1}. ${f}`));
  for (const line of feedbackLines(feedback)) console.log(line);
  console.log(`Report: ${out}`);
} else {
  process.stdout.write(report);
}
