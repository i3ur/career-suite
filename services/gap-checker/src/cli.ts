import { parseArgs } from "node:util";
import { checkSavedJob, listGaps, listJobs, saveJobPosting } from "./jobs.ts";
import { GapError } from "./service.ts";

// npm run jobs -- <command>: saved jobs and the gap list in the data folder,
// without the page or the HTTP service.

const USAGE = `Usage:
  npm run jobs -- save <posting URL | file | text> [--title T] [--company C]
  npm run jobs -- check <JOB-id> [--model claude-sonnet-5-5 | claude-opus-5-5]
  npm run jobs -- list            saved jobs
  npm run jobs -- gaps [JOB-id]   open gaps, all or one job's`;

async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { title: { type: "string" }, company: { type: "string" }, model: { type: "string" } },
  });
  const [command, ...rest] = positionals;

  if (command === "save" && rest.length) {
    const { job, created } = await saveJobPosting({ posting: rest.join(" "), title: values.title, company: values.company });
    console.log(`${created ? "Saved" : "Already saved"}: ${job.id}  ${job.title}${job.company ? ` (${job.company})` : ""}`);
    if (created) console.log(`Check it with: npm run jobs -- check ${job.id}`);
    return;
  }

  if (command === "check" && rest.length === 1) {
    const result = await checkSavedJob({ job: rest[0], model: values.model });
    const { written, removed, kept } = result.gaps;
    console.log(`${result.job.id}: ${result.report.summary}`);
    console.log(`${result.report.requirements.length} requirements; ${written.length} gaps written, ${removed.length} closed by the bank, ${kept.length} closed by you kept.`);
    for (const gap of written) console.log(`  ${gap.verdict === "gap" ? "gap    " : "partial"}  ${gap.need}  ${gap.requirement}`);
    for (const id of removed) console.log(`  removed  ${id}`);
    const { context } = result.report;
    for (const kind of ["duty", "stack"] as const) {
      const items = context.filter((c) => c.kind === kind).map((c) => c.item);
      if (items.length) console.log(`Context, not rated (${kind === "duty" ? "duties" : "stack"}): ${items.join("; ")}`);
    }
    console.log(`Fit matrix: fits/${result.fit.id}.md`);
    return;
  }

  if (command === "list" && rest.length === 0) {
    for (const job of listJobs()) console.log(`${job.id}  ${job.saved}  ${job.title}${job.company ? ` (${job.company})` : ""}`);
    return;
  }

  if (command === "gaps" && rest.length <= 1) {
    const gaps = listGaps().filter((g) => g.status === "open" && (!rest[0] || g.job === rest[0]));
    for (const gap of gaps) console.log(`${gap.id}  ${gap.verdict}  ${gap.need}  ${gap.requirement}`);
    return;
  }

  console.error(USAGE);
  process.exitCode = 2;
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof GapError || e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
