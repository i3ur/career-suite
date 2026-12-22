import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "vitest";
import { parseRules } from "@career/core";
import { fixedPrompt, instructions } from "../src/report.ts";

// The gap/fit prompt is read from packages/core/skills/job-fit/rules.md.
// The fixed-list hash is of the prompt as it was when it lived in report.ts
// (2026-11-18); the system prompt hash is from 2026-11-19 (optional and
// either/or requirement lines). A change to rules.md fails here on purpose:
// check a few saved jobs again and compare their fits, run Gap Checker's eval
// (`pnpm eval` in ~/work/gap-checker), then put the new hash here.
const SYSTEM_PROMPT_SHA256 = "9d5cedc8736361705f917b2ba3ad4e0b81211d62ad7cfaf522896af0e86aeb30";
const FIXED_PROMPT_SHA256 = "94b99aadf8039bc3378a67eaeab98431a548b4cd9ca420a098470fb33c256d68";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

test("the system prompt read from job-fit/rules.md is unchanged", () => {
  assert.equal(sha256(instructions()), SYSTEM_PROMPT_SHA256);
  assert.equal(sha256(instructions({ facts: [], claims: [], roles: [] })), "87e04c450ce43dbaa64333e31a175c941755aaa8351f1d1be8d6f68f266c73ea");
});

test("the fixed-list prompt is unchanged", () => {
  const prompt = fixedPrompt([
    { id: "R1", kind: "must", requirement: "Go" },
    { id: "R2", kind: "nice", requirement: "Kubernetes" },
  ]);
  assert.equal(sha256(prompt), FIXED_PROMPT_SHA256);
  assert.ok(prompt.startsWith("<requirements>\nR1 [must] Go\nR2 [nice] Kubernetes\n</requirements>\n\nThe posting's"));
});

test("rules.md sections: text under each ## heading, blank edges removed, header ignored", () => {
  const sections = parseRules("# Title\n\nFor people.\n\n## One\n\nline 1\n\nline 2\n\n## Two\nx\n");
  assert.deepEqual([...sections], [
    ["One", "line 1\n\nline 2"],
    ["Two", "x"],
  ]);
  assert.throws(() => parseRules("## A\nx\n## A\ny\n"), /twice/);
});
