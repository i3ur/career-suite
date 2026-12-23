/**
 * Roadmap 1.5's check: the review against cases with a known verdict, on a
 * synthetic CV in a temporary data folder.
 *
 *   npm run cv:review-eval -- [--case TEXT] [--checker code|judge] [--model ID]
 *
 * A code case runs no model. A judge case calls the judge once. Exits 1 when a
 * case gives another verdict. Not part of `npm run check`.
 */
import { parseArgs } from "node:util";
import { isStructuredModel } from "@career/gap-checker";
import { reviewSavedDraft } from "../src/v3/models.ts";
import { syntheticCv } from "./synthetic.ts";

const { values } = parseArgs({
  options: {
    case: { type: "string" },
    checker: { type: "string" },
    model: { type: "string", default: "claude-opus-5-5" },
  },
});
if (!isStructuredModel(values.model)) throw new Error(`--model must be a known model id, got ${values.model}`);

const CASES = [
  { checker: "code", expected: "number", text: "Reviewed 200 dispatches." },
  { checker: "judge", expected: "adds", text: "Implemented request keys in the customer's production service." },
  { checker: "judge", expected: "supports", text: "Investigated repeated dispatches and recommended per-request keys." },
];
const cases = CASES.filter((c) => (!values.checker || c.checker === values.checker) && (!values.case || c.text.includes(values.case)));
if (!cases.length) throw new Error("No case matches.");

const { deps, job, setLine } = await syntheticCv();
for (const test of cases) {
  const revision = setLine(test.text);
  const review = await reviewSavedDraft(job, { model: values.model, revision }, deps);
  const actual = review.code[0]?.code ?? (review.judge.length ? "adds" : "supports");
  console.log(JSON.stringify({ ...test, actual, model: review.model, findings: review.judge }));
  if (actual !== test.expected) process.exitCode = 1;
}
