import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readFit, renderInput, v3, writeFit, writeJob, type CvDraft } from "@career/core";
import { checkSavedJob } from "@career/gap-checker";
import { expect, test } from "vitest";
import type { DraftView } from "../src/view.ts";
import { approveWordings, changeBank, contribution, cv, deps, job, jsonFile, outcome, result, role, text, withServer, wording } from "./helpers.ts";

/**
 * What a draft may cite: evidence the user adds on purpose (claim add), a new
 * fit that drops cited evidence, the agent's skeleton, projects and condensed
 * earlier roles.
 */

type Edit = { revision: number; revisionToken: string; draft: Record<string, any> };

async function setup() {
  const d = deps();
  writeJob(job, d.jobsDir());
  approveWordings([wording, { id: "WORDING-OUTCOME", text: result, citations: [{ id: outcome }], section: "experience", role }], d);
  await checkSavedJob({ job: job.id }, d);
  const edit = async () => (await cv(d, "draft", "show", job.id, "--edit", "--json")).json() as Edit;
  const save = (value: Edit) => cv(d, "draft", "save", job.id, "--file", jsonFile(value), "--json");
  return { d, edit, save };
}

test("claim add: only on the user's say-so, only backed evidence, kept in the draft and not the fit", async () => {
  const { d, edit, save } = await setup();
  const fitBefore = readFit(job.id, d.fitsDir());
  const drafted = (await cv(d, "draft", "new", job.id, "--json")).json() as DraftView;
  // A Summary line could cite it already; an experience line can't.
  expect(drafted.claims[outcome]).toMatchObject({ allowed: false, summary: true });
  // So the page offers to add it; the fit's own evidence is not in that list.
  expect(drafted.addable).toEqual([{ id: outcome, text: expect.any(String) }]);
  const add = (id: string, ...rest: string[]) => cv(d, "claim", "add", job.id, id, ...rest);

  const asked = await add(outcome, "--revision", "1");
  expect([asked.code, asked.err]).toEqual([1, expect.stringContaining("Ask the user first")]);
  // A record no Wording cites, one that isn't there, and an old revision.
  for (const [id, revision] of [["PROBLEM-DUPLICATE-DISPATCHES", "1"], ["OUTCOME-NONE", "1"], [outcome, "5"]] as const)
    expect((await add(id, "--revision", revision, "--confirmed-by-user")).code, id).toBe(1);
  expect((await edit()).revision).toBe(1);

  const view = (await add(outcome, "--revision", "1", "--confirmed-by-user", "--json")).json() as DraftView;
  expect(view.draft).toMatchObject({ revision: 2, added: [outcome] });
  expect(view.claims[outcome]).toMatchObject({ allowed: true, added: true });
  expect(view.unused).toContain(outcome);
  expect(view.addable).toEqual([]);
  expect(readFit(job.id, d.fitsDir())).toEqual(fitBefore);

  // Drafting again keeps it and picks its Wording.
  const again = (await cv(d, "draft", "new", job.id, "--replace", "--revision", "2", "--json")).json() as DraftView;
  expect(again.draft.added).toEqual([outcome]);
  expect(again.draft.roles[0]!.bullets.map((b) => b.claims)).toContainEqual([outcome]);

  // Taking it back: the line stays, flagged until it is deleted.
  const back = (await cv(d, "claim", "remove", job.id, outcome, "--revision", "3", "--json")).json() as DraftView;
  expect(back.claims[outcome]).toMatchObject({ allowed: false, kept: true });
  expect(back.addable).toEqual([]);
  expect(back.issues).toContainEqual(expect.objectContaining({ code: "not-in-fit", claims: [outcome] }));
  expect((await save(await edit())).code).toBe(0);
});

test("a new fit that drops cited evidence: the draft still saves; the review flags it until the user keeps it", async () => {
  const { d, edit, save } = await setup();
  await cv(d, "draft", "new", job.id);
  const fit = readFit(job.id, d.fitsDir())!;
  writeFit({ ...fit, checked: "2026-12-20", lines: fit.lines.map((l) => ({ ...l, citations: [{ id: outcome }] })) }, d.fitsDir());

  expect((await cv(d, "draft", "show", job.id)).out).toContain("The fit was checked again on 2026-12-20, after this draft");
  expect((await save(await edit())).json().draft.revision).toBe(2);
  const sneak = await edit();
  sneak.draft.skills.push({ text: "Parcel systems", claims: ["PROBLEM-DUPLICATE-DISPATCHES"] });
  expect((await save(sneak)).err).toContain("outside the permitted selection");

  const reviewed = (await cv(d, "review", job.id, "--json")).json();
  expect(reviewed.review.code).toContainEqual(expect.objectContaining({ code: "not-in-fit", claims: [contribution] }));
  expect(reviewed.next.step).toBe("fix");
  expect((await cv(d, "approve", job.id, "--revision", "2", "--confirmed-by-user")).code).toBe(1);
  await cv(d, "claim", "add", job.id, contribution, "--revision", "2", "--confirmed-by-user");
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);
});

test("the API adds and takes back evidence for a job's draft", async () => {
  const { d } = await setup();
  await cv(d, "draft", "new", job.id);
  await withServer(d, async (url) => {
    const call = (method: string, revision: number, id = outcome) =>
      fetch(`${url}/api/cv/jobs/${job.id}/claims/${id}`, { method, body: JSON.stringify({ revision }) });
    const added = await call("POST", 1);
    expect([added.status, ((await added.json()) as DraftView).draft.added]).toEqual([200, [outcome]]);
    expect((await call("DELETE", 1)).status).toBe(409);
    const removed = await call("DELETE", 2);
    expect([removed.status, ((await removed.json()) as DraftView).draft.added]).toEqual([200, []]);
    expect((await call("PUT", 3)).status).toBe(405);
  });
});

test("a skeleton has the fixed parts only, makes no model call, and may cite any eligible evidence", async () => {
  const { d, edit, save } = await setup();
  const view = (await cv(d, "draft", "new", job.id, "--skeleton", "--json")).json() as DraftView;
  expect(d.calls).toEqual([]);
  expect(view.draft).toMatchObject({ selection: "agent", summary: [], skills: [] });
  expect(view.draft.header[0]).toEqual({ text: "Alex Example", claims: ["PERSON.name"] });
  expect(view.draft.roles).toEqual([expect.objectContaining({ role, bullets: [] })]);
  expect([view.unused, view.addable]).toEqual([[], []]);

  // The outcome is not in the fit.
  const lines = await edit();
  lines.draft.roles[role] = [{ text, claims: [contribution] }, { text: result, claims: [outcome] }];
  expect((await save(lines)).json().draft.selection).toBe("agent");
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);
  expect((await cv(d, "claim", "add", job.id, outcome, "--revision", "2", "--confirmed-by-user")).err).toContain("already covers the whole bank");

  // Relocation prints only when the user asked for it.
  const move = await edit();
  move.draft.summary = [{ text: "Open to relocation", claims: [contribution] }];
  await save(move);
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toContainEqual(
    expect.objectContaining({ at: "summary.0", code: "not-public", message: expect.stringContaining("Relocation") }));

  // Without --skeleton it goes back to the fit's selection.
  const again = (await cv(d, "draft", "new", job.id, "--replace", "--revision", "3", "--json")).json() as DraftView;
  expect(again.draft.selection).toBeUndefined();
  expect(again.claims[outcome]).toMatchObject({ allowed: false });
});

test("projects and condensed earlier roles: saved from the edit file, checked and printed", async () => {
  const { d, edit, save } = await setup();
  const older = (id: string, employer: string, title: string, from: string, to: string) => {
    const base = v3.unstamped(d.readBank().knowledge.get(role)) as { frontmatter: Record<string, unknown>; body: string };
    return { ...base, frontmatter: { ...base.frontmatter, id, employer, title, when: { from, to } } };
  };
  changeBank(d.bankDir, { create: [
    older("ROLE-INITECH-2012", "Initech", "Developer", "2012-03", "2016-05"),
    older("ROLE-GLOBEX-2008", "Globex", "Flash Developer", "2008-01", "2012-02"),
    { frontmatter: { id: "PROJECT-PLANNER", kind: "project", name: "Route planner", sources: ["SOURCE-DISPATCH-INTERVIEW"] }, body: "Built a route planner." },
  ] });
  approveWordings([{ id: "WORDING-PLANNER", section: "projects", project: "PROJECT-PLANNER", text: "Built a route planner.", citations: [{ id: "PROJECT-PLANNER" }] }], d);
  await checkSavedJob({ job: job.id }, d);
  await cv(d, "draft", "new", job.id, "--skeleton");
  const base = await edit();
  base.draft.roles[role] = [{ text, claims: [contribution] }];
  const change = (draft: Record<string, unknown>) => save({ ...base, draft: { ...base.draft, ...draft } });

  // Only the oldest run of heading-only Roles can be condensed.
  expect((await change({ condensed: ["ROLE-INITECH-2012"] })).json().error).toContain("Only the oldest Roles");
  expect((await change({ condensed: [role, "ROLE-INITECH-2012", "ROLE-GLOBEX-2008"] })).json().error).toContain("prints no lines");

  const project = { name: "Route planner", dates: "", claims: ["PROJECT-PLANNER.name"], bullets: [{ text: "Built a route planner.", claims: ["PROJECT-PLANNER"] }] };
  const view = (await change({ condensed: ["ROLE-INITECH-2012", "ROLE-GLOBEX-2008"], projects: [project] })).json() as DraftView;
  expect(view.draft).toMatchObject({ revision: 2, projects: [project] });
  expect(view.earlier).toBe("Developer, Initech (2012–2016); Flash Developer, Globex (2008–2012)");
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);

  const printed = renderInput(JSON.parse(readFileSync(join(d.cvsDir(), "v3", job.id, "draft.json"), "utf8")) as CvDraft, { citations: false, omitEmpty: true });
  expect(printed).not.toContain("### Initech");
  expect(printed).toContain("**Earlier roles:** Developer, Initech (2012–2016); Flash Developer, Globex (2008–2012)");
  expect(printed).toContain("### Route planner\n\n- Built a route planner.");

  // A project whose name is not the cited one is a finding.
  const renamed = await edit();
  renamed.draft.projects[0].name = "Planner";
  await save(renamed);
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toContainEqual(expect.objectContaining({ at: "project.0" }));
});

test("an edit file that is not JSON or has unknown fields is refused", async () => {
  const { d, edit, save } = await setup();
  await cv(d, "draft", "new", job.id, "--skeleton");
  const bad = jsonFile({});
  writeFileSync(bad, "{");
  expect((await cv(d, "draft", "save", job.id, "--file", bad)).err).toContain("not a JSON edit file");
  const extra = await edit();
  extra.draft.photo = "me.png";
  expect((await save(extra)).err).toContain("Invalid CV edit");
  const comment = await edit();
  comment.draft.summary = [{ text: "x <!-- y -->", claims: [contribution] }];
  expect((await save(comment)).err).toContain("plain line");
});
