import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { GUARD_MESSAGE, guardMessage, runGuard } from "../src/draft-guard.ts";

let data: string;
let scratch: string;

beforeAll(() => {
  data = mkdtempSync(join(tmpdir(), "draft-guard-data-"));
  for (const dir of ["cvs/reviews", "cvs/versions", "letters", "motivations", "bank/claims", "applications/acme/job"]) mkdirSync(join(data, dir), { recursive: true });
  writeFileSync(join(data, "cvs", "CV-ACME.md"), "draft\n");
  scratch = mkdtempSync(join(tmpdir(), "draft-guard-scratch-"));
});

describe("guardMessage", () => {
  it("blocks drafts, reviews, versions, letters and motivations", () => {
    expect(guardMessage(join(data, "cvs", "CV-ACME.md"), data)).toBe(GUARD_MESSAGE);
    expect(guardMessage(join(data, "cvs", "reviews", "CV-ACME.json"), data)).toBe(GUARD_MESSAGE);
    expect(guardMessage(join(data, "cvs", "versions", "CV-ACME-r3.md"), data)).toBe(GUARD_MESSAGE);
    expect(guardMessage(join(data, "letters", "Letter-ACME.md"), data)).toBe(GUARD_MESSAGE);
    expect(guardMessage(join(data, "motivations", "MOT-JOB-ACME.md"), data)).toBe(GUARD_MESSAGE);
  });

  it("blocks a new file in a folder that does not exist yet", () => {
    expect(guardMessage(join(data, "cvs", "new", "deep", "x.md"), data)).toBe(GUARD_MESSAGE);
  });

  it("allows scratch, bank and job files", () => {
    expect(guardMessage(join(scratch, "CV-ACME.md"), data)).toBeUndefined();
    expect(guardMessage(join(data, "bank", "claims", "CLM-X-01.md"), data)).toBeUndefined();
    expect(guardMessage(join(data, "applications", "acme", "job", "Lead at Acme.md"), data)).toBeUndefined();
    expect(guardMessage(join(data, "cvs-notes.md"), data)).toBeUndefined();
  });

  it("blocks a ../ path and a relative path that lead into cvs/", () => {
    expect(guardMessage(join(data, "bank", "..", "cvs", "CV-ACME.md"), data)).toBe(GUARD_MESSAGE);
    expect(guardMessage("../cvs/CV-ACME.md", data, join(data, "bank"))).toBe(GUARD_MESSAGE);
  });

  it("blocks a path through a symlink into cvs/", () => {
    const link = join(scratch, "link-to-cvs");
    symlinkSync(join(data, "cvs"), link);
    expect(guardMessage(join(link, "CV-ACME.md"), data)).toBe(GUARD_MESSAGE);
  });

  it("allows everything with no data root", () => {
    expect(guardMessage(join(data, "cvs", "CV-ACME.md"), undefined)).toBeUndefined();
  });
});

describe("runGuard", () => {
  const hook = (input: object) => JSON.stringify({ cwd: scratch, hook_event_name: "PreToolUse", ...input });

  it("exits 2 with the message for a cvs/ file, 0 otherwise", () => {
    const errs: string[] = [];
    const env = { CAREER_DATA: data };
    expect(runGuard(hook({ tool_name: "Edit", tool_input: { file_path: join(data, "cvs", "CV-ACME.md") } }), env, (s) => errs.push(s))).toBe(2);
    expect(errs).toEqual([GUARD_MESSAGE]);
    expect(runGuard(hook({ tool_name: "NotebookEdit", tool_input: { notebook_path: join(data, "letters", "x.ipynb") } }), env, () => {})).toBe(2);
    expect(runGuard(hook({ tool_name: "Write", tool_input: { file_path: join(scratch, "x.md") } }), env, () => {})).toBe(0);
  });

  it("exits 0 with a note when the input is broken", () => {
    const errs: string[] = [];
    expect(runGuard("not json", { CAREER_DATA: data }, (s) => errs.push(s))).toBe(0);
    expect(errs[0]).toMatch(/^draft-guard: skipped/);
  });
});
