import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { contextLines } from "./context.ts";
import { formatJobs, checkSavedJob, listGaps, listJobs, refreshContext, saveJobPosting, setRequirements, showJob } from "./jobs.ts";
import { PostingError } from "./posting.ts";
import { GapError } from "./service.ts";

// npm run jobs -- <command>: saved jobs and the gap list in the data folder,
// without the page or the HTTP service. --json prints one JSON value instead
// of text, for agents (the job-create-jd, job-reqs and job-fit skills).

const USAGE = `Usage:
  npm run jobs -- save <posting URL | file | text> [--title T] [--company C] [--url U]
  npm run jobs -- check <JOB-id> [--model claude-opus-5-5 | claude-sonnet-5-5]
  npm run jobs -- show <JOB-id>                       requirements and the latest fit, no model call
  npm run jobs -- requirements <JOB-id> --set <FILE>  replace the requirement list (JSON array of {id?, requirement, need?})
  npm run jobs -- context <JOB-id> [--model M]        read duties, stacks and interview steps again; requirements and fit stay
  npm run jobs -- list            saved jobs
  npm run jobs -- fmt             rewrite every job file in today's layout (original posting, then requirements found)
  npm run jobs -- gaps [JOB-id]   open gaps, all or one job's
Every command takes --json.`;

async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      title: { type: "string" },
      company: { type: "string" },
      url: { type: "string" },
      model: { type: "string" },
      set: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });
  const [command, ...rest] = positionals;
  const json = values.json;
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

  if (command === "save" && rest.length) {
    const { job, created } = await saveJobPosting({ posting: rest.join(" "), title: values.title, company: values.company, url: values.url });
    if (json) return print({ created, job });
    console.log(`${created ? "Saved" : "Already saved"}: ${job.id}  ${job.title}${job.company ? ` (${job.company})` : ""}`);
    if (created) console.log(`Check it with: npm run jobs -- check ${job.id}`);
    return;
  }

  if (command === "check" && rest.length === 1) {
    const result = await checkSavedJob({ job: rest[0], model: values.model });
    if (json) {
      const { gaps, report, model, retried } = result;
      return print({
        ...showJob(result.job.id),
        model,
        ...(retried ? { retried } : {}),
        context: report.context,
        gaps: { written: gaps.written.map((g) => g.id), removed: gaps.removed, kept: gaps.kept },
      });
    }
    const { written, removed, kept } = result.gaps;
    console.log(`${result.job.id}: ${result.report.summary}`);
    console.log(`${result.report.requirements.length} requirements; ${written.length} gaps written, ${removed.length} closed by the bank, ${kept.length} closed by you kept.`);
    for (const gap of written) console.log(`  ${gap.verdict === "gap" ? "gap    " : "partial"}  ${gap.need}  ${gap.requirement}`);
    for (const id of removed) console.log(`  removed  ${id}`);
    for (const line of contextLines(result.job)) console.log(line);
    console.log(`Fit matrix: fits/v3/${result.fit.id}.json`);
    return;
  }

  if (command === "show" && rest.length === 1) {
    const shown = showJob(rest[0]);
    if (json) return print(shown);
    const { job, fit } = shown;
    console.log(`${job.id}  ${job.title}${job.company ? ` (${job.company})` : ""}  saved ${job.saved}${job.url ? `  ${job.url}` : ""}`);
    if (!job.requirements?.length) console.log("No requirement list yet: the first check makes it.");
    if (fit) console.log(`Checked ${fit.checked}${fit.stale ? " (requirements or evidence changed: check again)" : ""}: ${fit.summary}`);
    const lines = new Map(fit?.lines.map((l) => [l.ref, l]));
    for (const r of job.requirements ?? []) {
      const verdict = lines.get(r.id)?.verdict ?? "-";
      console.log(`  ${r.id.padEnd(4)} ${r.need.padEnd(4)} ${verdict.padEnd(7)} ${r.requirement}`);
    }
    for (const line of contextLines(job)) console.log(line);
    return;
  }

  if (command === "context" && rest.length === 1) {
    const { posting: _posting, ...job } = await refreshContext({ job: rest[0], model: values.model });
    if (json) return print({ job });
    console.log(`${job.id}: context saved; requirements and fit unchanged.`);
    for (const line of contextLines(job)) console.log(line);
    return;
  }

  if (command === "requirements" && rest.length === 1 && values.set) {
    const job = setRequirements(rest[0], JSON.parse(readFileSync(values.set, "utf8")));
    if (json) return print({ job: showJob(job.id).job });
    console.log(`${job.id}: ${job.requirements!.length} requirements saved. Check again: npm run jobs -- check ${job.id}`);
    for (const r of job.requirements!) console.log(`  ${r.id.padEnd(4)} ${r.need.padEnd(4)} ${r.requirement}`);
    return;
  }

  if (command === "fmt" && rest.length === 0) {
    const changed = formatJobs();
    if (json) return print({ changed });
    console.log(changed.length ? `Rewrote ${changed.length}: ${changed.join(", ")}` : "All job files are in today's layout.");
    return;
  }

  if (command === "list" && rest.length === 0) {
    const jobs = listJobs();
    if (json) return print(jobs);
    for (const job of jobs) console.log(`${job.id}  ${job.saved}  ${job.title}${job.company ? ` (${job.company})` : ""}`);
    return;
  }

  if (command === "gaps" && rest.length <= 1) {
    const gaps = listGaps().filter((g) => g.status === "open" && (!rest[0] || g.job === rest[0]));
    if (json) return print(gaps);
    for (const gap of gaps) console.log(`${gap.id}  ${gap.verdict}  ${gap.need}  ${gap.requirement}`);
    return;
  }

  console.error(USAGE);
  process.exitCode = 2;
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof GapError || e instanceof PostingError || e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
