/**
 * Smoke check of the on-demand critique: one critique of a synthetic CV, in a
 * temporary data folder. It shows that the command works; it does not score
 * the critique's judgment. One model call. Not part of `npm run check`.
 *
 *   npm run cv:critique-eval -- [--model ID]
 */
import { parseArgs } from "node:util";
import { isStructuredModel } from "@career/gap-checker";
import { runCritique } from "../src/critique-run.ts";
import { syntheticCv } from "./synthetic.ts";

const { values } = parseArgs({ options: { model: { type: "string", default: "claude-opus-5-5" } } });
if (!isStructuredModel(values.model)) throw new Error(`--model must be a known model id, got ${values.model}`);

const { job } = await syntheticCv();
const { critique, out } = await runCritique({ target: job, model: values.model });
console.log(JSON.stringify({ score: critique.score, rules: critique.rules.length, report: out }));
