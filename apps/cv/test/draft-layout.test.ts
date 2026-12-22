import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readDraft, renderInput, v2, writeFit, writeJob } from "@career/core";
import { expect, test } from "vitest";
import { runCv, type CvCliDeps } from "../src/cli.ts";
import { approved, bankV2, deps, entity, fit, job } from "./helpers.ts";

/**
 * A draft's Projects section (lines citing Claims with no Role) and its
 * condensed earlier roles (the oldest heading-only Roles printed as one line),
 * both edited through the edit file draft save takes.
 */

const bank = new v2.BankV2("/bank", undefined, [
  ...bankV2.entities,
  entity("ROLE-INITECH-2012", "role", { employer: "Initech", title: "Developer", start: "2012-03", end: "2016-05" }),
  entity("CLM-INITECH-TITLE-01", "claim", { ...approved("Title.", ["Developer, Initech"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-INITECH-2012"] }),
  entity("ROLE-GLOBEX-2008", "role", { employer: "Globex", title: "Flash Developer", start: "2008-01", end: "2012-02" }),
  entity("CLM-GLOBEX-TITLE-01", "claim", { ...approved("Title.", ["Flash Developer, Globex"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-GLOBEX-2008"] }),
  entity("CLM-SKILL-PLANNER-01", "claim", { ...approved("Builds a route planner in Go as a personal project.", ["Built a route planner in Go"]), visibility: "public_cv", role_tags: ["skill"] }),
], []);

function setup(): CvCliDeps {
  const d: CvCliDeps = { ...deps(), readBank: () => bank };
  writeJob(job, d.jobsDir());
  writeFit(fit, d.fitsDir());
  return d;
}

async function cv(d: CvCliDeps, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCv(argv, d, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n"), json: () => JSON.parse(out.join("\n")) };
}

const tmp = mkdtempSync(join(tmpdir(), "cv-layout-"));
function file(name: string, value: unknown): string {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test("projects and condensed earlier roles: saved from the edit file, checked, kept on drafting again, printed", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id);
  await cv(d, "claim", "add", job.id, "CLM-SKILL-PLANNER-01", "--confirmed-by-user");
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  expect(edit.draft).toMatchObject({ projects: [], condensed: [] });

  const save = async (name: string, change: Record<string, unknown>) => cv(d, "draft", "save", job.id, "--file", file(name, { ...edit, draft: { ...edit.draft, ...change } }), "--json");

  // Only the oldest run of heading-only Roles can be condensed.
  expect((await save("a.json", { condensed: ["ROLE-INITECH-2012"] })).json().error).toContain("Only the oldest Roles");
  expect((await save("b.json", { condensed: ["ROLE-ACME-2020", "ROLE-INITECH-2012", "ROLE-GLOBEX-2008"] })).json().error).toContain("prints no lines");
  // A project needs a name and a line.
  expect((await save("c.json", { projects: [{ name: "", dates: "", bullets: [{ text: "x", claims: [] }] }] })).json().error).toBe("Project 1 needs a name.");
  expect((await save("d.json", { projects: [{ name: "Planner", dates: "", bullets: [] }] })).json().error).toContain("needs at least one line");

  const project = { name: "Route planner", dates: "", bullets: [{ text: "Built a route planner in Go", claims: ["CLM-SKILL-PLANNER-01"] }] };
  const saved = await save("ok.json", { condensed: ["ROLE-GLOBEX-2008", "ROLE-INITECH-2012"], projects: [project] });
  expect(saved.code).toBe(0);
  const view = saved.json();
  expect(view.draft).toMatchObject({ revision: 3, condensed: ["ROLE-INITECH-2012", "ROLE-GLOBEX-2008"], projects: [project] });
  expect(view.earlier).toBe("Developer, Initech (2012–2016); Flash Developer, Globex (2008–2012)");
  expect(view.issues.filter((i: { at: string }) => i.at.startsWith("project."))).toEqual([]);
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);

  // Left out of the edit file: kept as they are.
  const { projects: _p, condensed: _c, ...rest } = edit.draft;
  expect((await cv(d, "draft", "save", job.id, "--file", file("keep.json", { revision: 3, draft: rest }), "--json")).json().draft).toMatchObject({
    condensed: ["ROLE-INITECH-2012", "ROLE-GLOBEX-2008"],
    projects: [project],
  });

  const printed = renderInput(readDraft(job.id, d.cvsDir())!);
  expect(printed).not.toContain("### Initech");
  expect(printed).toContain("**Earlier roles:** Developer, Initech (2012–2016); Flash Developer, Globex (2008–2012)");
  expect(printed).toContain("## Projects\n\n### Route planner\n\n- Built a route planner in Go");

  // Drafting again keeps the condensed Roles (a layout choice), not the project lines.
  const again = (await cv(d, "draft", "new", job.id, "--replace", "--revision", "4", "--json")).json();
  expect(again.draft.condensed).toEqual(["ROLE-INITECH-2012", "ROLE-GLOBEX-2008"]);
  expect(again.draft.projects).toBeUndefined();
});
