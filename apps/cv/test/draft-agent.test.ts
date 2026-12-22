import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readDraft, v2, writeFit, writeJob } from "@career/core";
import { expect, test } from "vitest";
import { runCv, type CvCliDeps } from "../src/cli.ts";
import { approved, bankV2, deps, entity, fit, job } from "./helpers.ts";

/**
 * A job CV the agent fills (cv-draft skill): `draft new --skeleton` writes the
 * fixed parts only, marked `selection: agent`, and such a draft may cite any
 * CV-eligible Claim, not only its fit's.
 */

const bank = new v2.BankV2("/bank", undefined, [
  ...bankV2.entities,
  entity("CLM-ACME-EMBED-01", "claim", { ...approved("Worked embedded with a partner's team.", ["Embedded with a partner's team"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-ACME-SECRET-01", "claim", { ...approved("Secret.", ["Secret"]), visibility: "private", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-PROFILE-RELOCATION-01", "claim", { ...approved("Open to relocation.", ["Open to relocation"]), visibility: "public_cv", role_tags: ["identity"] }),
], []);

function setup(): CvCliDeps {
  let summaryCalls = 0;
  const d: CvCliDeps = { ...deps(), readBank: () => bank };
  const writer = d.summaryWriter!;
  d.summaryWriter = async (...a) => {
    summaryCalls++;
    return writer(...a);
  };
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  return Object.assign(d, { calls: () => summaryCalls });
}

async function cv(d: CvCliDeps, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCv(argv, d, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n"), json: () => JSON.parse(out.join("\n")) };
}

const tmp = mkdtempSync(join(tmpdir(), "cv-agent-"));
function file(name: string, value: unknown): string {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test("draft new --skeleton: fixed parts only, no model call, marked selection: agent", async () => {
  const d = setup() as CvCliDeps & { calls: () => number };
  const view = (await cv(d, "draft", "new", job.id, "--skeleton", "--json")).json();
  expect(d.calls()).toBe(0);
  expect(view.draft).toMatchObject({ selection: "agent", summary: [], skills: [] });
  expect(view.draft.header.map((l: { claims: string[] }) => l.claims[0])).toEqual(["CLM-PROFILE-NAME-01"]);
  expect(view.draft.roles).toEqual([expect.objectContaining({ role: "ROLE-ACME-2020", bullets: [] })]);
  expect([view.unused, view.addable]).toEqual([[], []]);
  // The marker survives the file.
  expect(readDraft(job.id, d.cvsDir())!.selection).toBe("agent");
});

test("an agent draft may cite any CV-eligible Claim; hidden ones and relocation (unless asked) stay refused", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id, "--skeleton");
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  // CLM-ACME-EMBED-01 is not in the fit.
  edit.draft.roles["ROLE-ACME-2020"] = [
    { text: "Wrote Go services", claims: ["CLM-GO-01"] },
    { text: "Embedded with a partner's team", claims: ["CLM-ACME-EMBED-01"] },
  ];
  const saved = await cv(d, "draft", "save", job.id, "--file", file("ok.json", edit), "--json");
  expect(saved.code).toBe(0);
  expect(saved.json().draft.selection).toBe("agent");
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);

  const hidden = structuredClone(edit);
  hidden.revision = 2;
  hidden.draft.roles["ROLE-ACME-2020"].push({ text: "Secret", claims: ["CLM-ACME-SECRET-01"] });
  const refused = await cv(d, "draft", "save", job.id, "--file", file("hidden.json", hidden));
  expect([refused.code, refused.err]).toEqual([1, expect.stringContaining("Not a Claim this CV may print")]);
  expect(refused.err).not.toContain("claim add");

  const move = structuredClone(edit);
  move.revision = 2;
  move.draft.header.push({ text: "Open to relocation", claims: ["CLM-PROFILE-RELOCATION-01"] });
  expect((await cv(d, "draft", "save", job.id, "--file", file("move.json", move))).code).toBe(1);
});

test("claim add is refused on an agent draft; a draft new without --skeleton goes back to the fit", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id, "--skeleton");
  const add = await cv(d, "claim", "add", job.id, "CLM-ACME-EMBED-01", "--confirmed-by-user");
  expect([add.code, add.err]).toEqual([1, expect.stringContaining("may cite any CV-eligible Claim already")]);

  const again = (await cv(d, "draft", "new", job.id, "--replace", "--revision", "1", "--json")).json();
  expect(again.draft.selection).toBeUndefined();
  expect(again.addable.map((c: { id: string }) => c.id)).toContain("CLM-ACME-EMBED-01");
});
