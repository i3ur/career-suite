import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { check, goalFiles, remind, type Judge } from "../scripts/goal-hook.ts";

const session_id = "abc-123";
let root: string;
const setGoal = () => writeFileSync(goalFiles(root, session_id).goal, "Goal: agree on the data model\n");
const never: Judge = () => {
  throw new Error("the judge must not run");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "goal-hook-"));
  mkdirSync(join(root, ".goals"));
});

describe("remind", () => {
  it("asks for a goal when the session has none", () => {
    expect(remind({ session_id, prompt: "hi" }, root)).toContain(goalFiles(root, session_id).goal);
  });

  it("adds the goal and keeps the user's message for the check", () => {
    setGoal();
    expect(remind({ session_id, prompt: "next step" }, root)).toContain("Goal: agree on the data model");
    expect(readFileSync(goalFiles(root, session_id).prompt, "utf8")).toBe("next step");
  });

  it("refuses a session id that is not a plain name", () => {
    expect(() => remind({ session_id: "../x" }, root)).toThrow();
  });
});

describe("check", () => {
  const input = { session_id, last_assistant_message: "Should I change the CV app?" };

  it("does not run without a goal", () => {
    expect(check(input, root, never)).toBeUndefined();
  });

  it("sends the agent back only once per turn", () => {
    setGoal();
    expect(check({ ...input, stop_hook_active: true }, root, never)).toBeUndefined();
  });

  it("gives the judge the goal, the user's message and the answer", () => {
    setGoal();
    remind({ session_id, prompt: "go on" }, root);
    let seen = "";
    const ok: Judge = (prompt) => {
      seen = prompt;
      return { drift: false, reason: "on goal" };
    };
    expect(check(input, root, ok)).toBeUndefined();
    for (const text of ["agree on the data model", "go on", "change the CV app"]) expect(seen).toContain(text);
  });

  it("blocks on drift with the reason", () => {
    setGoal();
    const out = check(input, root, () => ({ drift: true, reason: "The CV app is not the data model." }));
    expect(out).toMatchObject({ decision: "block", reason: expect.stringContaining("The CV app is not the data model.") });
  });

  it("lets the turn end, with a warning, when the judge fails", () => {
    setGoal();
    const out = check(input, root, never);
    expect(out).toEqual({ systemMessage: "Drift check did not run (the judge must not run)" });
  });
});
