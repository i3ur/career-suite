import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { requestBank, requestReport, serviceUrl, type CheckedReport, type GapResponse } from "../src/gap-service.ts";
import { isModelId, MODELS, type ModelId } from "../src/models.ts";
import { faithfulnessCall, inputHash, JUDGE_MODEL, recallCall, runJudge, type Faithfulness, type JudgeUsage, type Label, type Recall } from "./judges.ts";
import { ISSUE_LEGEND, scoreRow, table, type Row } from "./metrics.ts";

// npm run gap-checker:eval -- [--model opus]... [--only id,id] [--resume runDir] [--no-judge] [--concurrency n]
//
// Reports come from the Gap Checker service (npm run gap), the
// same path the page takes. Postings and the bank are personal: the config
// points at them where they live, and everything this writes goes to
// eval/local/ (gitignored).

type Config = {
  postingsDir: string;
  postings: { id: string; group: string; file: string }[];
};

const LOCAL = process.env.GAP_EVAL_DIR || path.resolve(import.meta.dirname, "local");

const { values } = parseArgs({
  options: {
    model: { type: "string", multiple: true, default: ["opus"] },
    only: { type: "string" },
    resume: { type: "string" },
    "no-judge": { type: "boolean", default: false },
    concurrency: { type: "string", default: "3" },
    config: { type: "string", default: path.join(LOCAL, "config.json") },
  },
});

function modelId(name: string): ModelId {
  const id = MODELS.find((m) => m.id === name || m.label.toLowerCase().startsWith(name.toLowerCase()))?.id;
  if (!id || !isModelId(id)) throw new Error(`Unknown model "${name}"; use ${MODELS.map((m) => m.id).join(" or ")}`);
  return id;
}

async function readJson<T>(file: string): Promise<T | undefined> {
  return existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as T) : undefined;
}

const writeJson = (file: string, data: unknown) => writeFile(file, JSON.stringify(data, null, 2) + "\n");

async function pool<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Saved = { checked?: CheckedReport; ms?: number; error?: string };
type Judged<T> = { output: T; usage: JudgeUsage; inputHash?: string };

async function main() {
  const config = await readJson<Config>(values.config);
  if (!config) throw new Error(`No eval config at ${values.config} (copy eval/config.example.json)`);
  const only = values.only?.split(",");
  const postings = config.postings.filter((p) => !only || only.includes(p.id));
  const models = values.resume ? [undefined] : values.model.map(modelId);
  const concurrency = Number(values.concurrency);
  const bank = await requestBank();
  const health = (await (await fetch(`${serviceUrl()}/health`)).json()) as { mode: string };
  console.log(`service ${serviceUrl()} (mode ${health.mode}), ${postings.length} postings, bank ${bank.facts.length} facts, judge ${values["no-judge"] ? "off" : JUDGE_MODEL}`);

  for (const requested of models) {
    const runDir = values.resume
      ? path.resolve(values.resume)
      : path.join(LOCAL, "runs", `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${requested!.replace("claude-", "")}`);
    await mkdir(runDir, { recursive: true });
    const bankDigest = createHash("sha256").update(bank.rendered).digest("hex");
    const meta = (await readJson<{ model: ModelId; bankDigest?: string }>(path.join(runDir, "run.json"))) ?? { model: requested! };
    if (values.resume && meta.bankDigest !== bankDigest) throw new Error("Cannot resume against changed or unverified bank input");
    await writeJson(path.join(runDir, "run.json"), { ...meta, bankDigest, mode: health.mode, service: serviceUrl(), judge: JUDGE_MODEL });
    console.log(`\n${meta.model} → ${path.relative(process.cwd(), runDir)}`);

    const rows: Row[] = [];
    const judgeUsage: JudgeUsage[] = [];
    await pool(postings, concurrency, async (p) => {
      const file = (kind: string) => path.join(runDir, `${p.id}.${kind}.json`);
      let saved = await readJson<Saved>(file("report"));
      if (!saved?.checked) {
        const posting = await readFile(path.join(config.postingsDir, p.file), "utf8");
        const start = Date.now();
        try {
          // Only the checked report is kept; evidence and fetched are for the page.
          const response: Partial<GapResponse> = await requestReport(posting, meta.model);
          delete response.citations;
          delete response.evidence;
          delete response.fetched;
          saved = { checked: response as CheckedReport, ms: Date.now() - start };
        } catch (e) {
          saved = { error: message(e), ms: Date.now() - start };
        }
        await writeJson(file("report"), saved);
        console.log(`  ${p.id}: report ${saved.error ? `failed (${saved.error.slice(0, 80)})` : `${saved.checked!.stats.requirements} reqs`} in ${((saved.ms ?? 0) / 1000).toFixed(0)} s`);
      }

      const labels = (await readJson<{ requirements: Label[] }>(path.join(LOCAL, "labels", `${p.id}.json`)))?.requirements;
      const checked = saved.checked;
      let unjudged = 0;
      // A saved judgment counts only while its input is the same: a change of
      // the rules, the judge's model, the report or the labels judges it again.
      const judged = async <T>(kind: string, call: Parameters<typeof runJudge<T>>[0]): Promise<T | undefined> => {
        const hash = inputHash(call);
        const old = await readJson<Judged<T>>(file(kind));
        if (old?.inputHash === hash) return old.output;
        try {
          const result = await runJudge(call);
          await writeJson(file(kind), { ...result, inputHash: hash });
          judgeUsage.push(result.usage);
          return result.output;
        } catch (e) {
          unjudged++;
          console.log(`  ${p.id}: ${kind} judge failed (${message(e).slice(0, 120)})`);
          return undefined;
        }
      };
      const judging = checked && !values["no-judge"];
      const faithfulness = judging ? await judged<Faithfulness>("faithfulness", faithfulnessCall(bank, checked.report)) : undefined;
      const recall = judging && labels ? await judged<Recall>("recall", recallCall(labels, checked.report)) : undefined;
      rows.push(scoreRow({ posting: p.id, group: p.group, error: saved.error, checked, ms: saved.ms, faithfulness, bank: bank.rendered, labels, recall, unjudged }));
    });

    const order = postings.map((p) => p.id);
    rows.sort((a, b) => order.indexOf(a.posting) - order.indexOf(b.posting));
    const out = table(rows);
    const judged = judgeUsage.length
      ? `Judge calls this time: ${judgeUsage.length}, ${(judgeUsage.reduce((n, u) => n + u.ms, 0) / 1000).toFixed(0)} s, ${judgeUsage.reduce((n, u) => n + (u.outputTokens ?? 0), 0)} output tokens.`
      : "No new judge calls.";
    await writeJson(path.join(runDir, "summary.json"), { model: meta.model, rows });
    await writeFile(path.join(runDir, "summary.md"), `# ${meta.model}\n\n${out}\n\nIssues: ${ISSUE_LEGEND}.\n`);
    console.log(`\n${out}\n\nIssues: ${ISSUE_LEGEND}.\n${judged}`);
    const missing = rows.reduce((n, r) => n + r.unjudged, 0);
    if (missing) {
      console.error(`${missing} judgments are missing, so the rates above leave out their lines. Run again with --resume ${path.relative(process.cwd(), runDir)}`);
      process.exitCode = 1;
    }
  }
}

main().catch((e) => {
  console.error(message(e));
  process.exit(1);
});
