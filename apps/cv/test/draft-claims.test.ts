import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readDraft, v2, writeFit, writeJob, type Fit } from "@career/core";
import { expect, test } from "vitest";
import { runCv, type CvCliDeps } from "../src/cli.ts";
import { draftCitations } from "../src/draft.ts";
import { approved, bankV2, deps, entity, fit, job, withServer } from "./helpers.ts";

/**
 * Claims beyond the fit: the user adds an approved bank Claim to one draft on
 * purpose (claim add, stored in the draft), and a new fit that drops a Claim
 * the draft cites doesn't make the draft unsavable (kept, with a warning).
 */

const bank = new v2.BankV2("/bank", undefined, [
  ...bankV2.entities,
  entity("CLM-ACME-EMBED-01", "claim", { ...approved("Worked embedded with a partner's team.", ["Embedded with a partner's team"]), visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-ACME-WIP-01", "claim", { statement: "Not approved yet.", wording: ["Not approved"], visibility: "public_cv", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
  entity("CLM-ACME-SECRET-01", "claim", { ...approved("Secret.", ["Secret"]), visibility: "private", role_tags: ["x"], links: ["ROLE-ACME-2020"] }),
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

const tmp = mkdtempSync(join(tmpdir(), "cv-claims-"));
function file(name: string, value: unknown): string {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test("claim add: only on the user's say-so, only approved CV-eligible Claims, stored in the draft and not the fit", async () => {
  const d = setup();
  const drafted = (await cv(d, "draft", "new", job.id, "--json")).json();
  expect(drafted.addable.map((c: { id: string }) => c.id)).toEqual(["CLM-ACME-EMBED-01"]);

  const asked = await cv(d, "claim", "add", job.id, "CLM-ACME-EMBED-01");
  expect([asked.code, asked.err]).toEqual([1, expect.stringContaining("Ask the user first")]);
  expect(readDraft(job.id, d.cvsDir())!.added).toBeUndefined();

  expect((await cv(d, "claim", "add", job.id, "CLM-ACME-WIP-01", "--confirmed-by-user")).err).toContain("wording is not approved");
  expect((await cv(d, "claim", "add", job.id, "CLM-ACME-SECRET-01", "--confirmed-by-user")).err).toContain("may not print on a CV");
  expect((await cv(d, "claim", "add", job.id, "CLM-NOPE-01", "--confirmed-by-user", "--json")).json()).toEqual({ error: "No Claim CLM-NOPE-01 in the bank.", status: 404 });
  expect((await cv(d, "claim", "add", job.id, "CLM-ACME-EMBED-01", "--revision", "5", "--confirmed-by-user")).err).toBe(
    "The draft changed since this page loaded it. Reload to see it.",
  );

  const added = await cv(d, "claim", "add", job.id, "CLM-ACME-EMBED-01", "--revision", "1", "--confirmed-by-user", "--json");
  expect(added.code).toBe(0);
  const view = added.json();
  expect(view.draft).toMatchObject({ revision: 2, added: ["CLM-ACME-EMBED-01"] });
  expect(view.claims["CLM-ACME-EMBED-01"]).toMatchObject({ allowed: true, added: true });
  expect(view.unused).toContain("CLM-ACME-EMBED-01");
  expect(view.addable).toEqual([]);
  // Adding it again changes nothing.
  expect((await cv(d, "claim", "add", job.id, "CLM-ACME-EMBED-01", "--confirmed-by-user", "--json")).json().draft.revision).toBe(2);

  // A line may now cite it; the review's code check doesn't flag it.
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  edit.draft.roles["ROLE-ACME-2020"].push({ text: "Embedded with a partner's team", claims: ["CLM-ACME-EMBED-01"] });
  expect((await cv(d, "draft", "save", job.id, "--file", file("add.json", edit), "--json")).json().draft.revision).toBe(3);
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);

  // Drafting again keeps it.
  const again = (await cv(d, "draft", "new", job.id, "--replace", "--revision", "3", "--json")).json();
  expect(again.draft.added).toEqual(["CLM-ACME-EMBED-01"]);
  expect(again.draft.roles[0].bullets.map((b: { claims: string[] }) => b.claims[0])).toContain("CLM-ACME-EMBED-01");

  // Taking it back: the line stays, kept with a warning.
  const back = (await cv(d, "claim", "remove", job.id, "CLM-ACME-EMBED-01", "--json")).json();
  expect(back.draft.added).toBeUndefined();
  expect(back.claims["CLM-ACME-EMBED-01"]).toMatchObject({ allowed: false, kept: true });
  expect(back.issues.filter((i: { level: string }) => i.level === "error")).toEqual([]);
  expect((await cv(d, "claim", "remove", job.id, "CLM-ACME-EMBED-01")).err).toBe("CLM-ACME-EMBED-01 was not added to this CV.");
});

test("a new fit that drops a cited Claim: the draft still saves, with a warning; the review flags it until the user keeps it", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id);
  // The fit runs again and leaves out CLM-GO-01, which the draft cites.
  const refit: Fit = { ...fit, checked: "2026-12-01", lines: fit.lines.map((l) => ({ ...l, claims: l.claims.filter((c) => c !== "CLM-GO-01") })) };
  writeFit(refit, d.fitsDir());

  const shown = await cv(d, "draft", "show", job.id, "--json");
  const view = shown.json();
  expect(view.claims["CLM-GO-01"]).toMatchObject({ allowed: false, kept: true });
  expect(view.issues.filter((i: { level: string }) => i.level === "error")).toEqual([]);
  expect(view.issues.find((i: { code: string }) => i.code === "not-in-fit")).toMatchObject({ level: "warning", claims: ["CLM-GO-01"] });
  expect((await cv(d, "draft", "show", job.id)).out).toContain("Kept, but the latest fit no longer picks them: CLM-GO-01.");

  // Saving the draft as it is works; a new Claim outside the fit is still refused.
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  expect((await cv(d, "draft", "save", job.id, "--file", file("same.json", edit), "--json")).json().draft.revision).toBe(2);
  const sneak = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  sneak.draft.skills.push({ text: "Embedded with a partner's team", claims: ["CLM-ACME-EMBED-01"] });
  const refused = await cv(d, "draft", "save", job.id, "--file", file("sneak.json", sneak));
  expect(refused.code).toBe(1);
  expect(refused.err).toContain("Not a Claim this job's fit allows or you added: CLM-ACME-EMBED-01.");

  // The review flags the kept Claim; keeping it on purpose clears that.
  const reviewed = (await cv(d, "review", job.id, "--json")).json();
  // Every line citing it (the Go bullet, and the Summary that leads with it).
  expect(reviewed.review.code.length).toBeGreaterThan(0);
  for (const f of reviewed.review.code as { code: string; message: string }[]) {
    expect(f.code).toBe("not-in-fit");
    expect(f.message).toContain("Outside this job's fit: CLM-GO-01.");
  }
  expect(reviewed.next.step).toBe("fix");
  await cv(d, "claim", "add", job.id, "CLM-GO-01", "--confirmed-by-user");
  const clean = (await cv(d, "review", job.id, "--json")).json();
  expect(clean.review.code).toEqual([]);
  expect(clean.claims["CLM-GO-01"]).toMatchObject({ allowed: true, added: true });
  expect(clean.claims["CLM-GO-01"].kept).toBeUndefined();
});

test("draftCitations: a Claim a new fit dropped is kept while editing and exporting, never for review or approve", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id);
  const draft = readDraft(job.id, d.cvsDir())!;
  const refit: Fit = { ...fit, checked: "2026-12-01", lines: fit.lines.map((l) => ({ ...l, claims: l.claims.filter((c) => c !== "CLM-GO-01") })) };
  const source = { job, fit: refit };

  const at = (step: "edit" | "review" | "approve" | "export") => draftCitations(step, source, bank, draft);
  for (const step of ["edit", "review", "approve", "export"] as const) expect(at(step).allowed.has("CLM-GO-01")).toBe(false);
  expect(at("edit").kept).toEqual(new Set(["CLM-GO-01"]));
  expect(at("export").kept).toEqual(new Set(["CLM-GO-01"]));
  expect(at("review").kept).toEqual(new Set());
  expect(at("approve").kept).toEqual(new Set());

  // Saving an edit keeps what the saved draft cited, not what the edit adds.
  const edited = { ...draft, skills: [...draft.skills, { text: "Embedded with a partner's team", claims: ["CLM-ACME-EMBED-01"] }] };
  expect(draftCitations("edit", source, bank, edited, draft).kept).toEqual(new Set(["CLM-GO-01"]));
});

test("an approved revision still exports after a new fit drops one of its Claims; approving a new one needs the Claim kept on purpose", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id);
  expect((await cv(d, "review", job.id, "--json")).json().review.code).toEqual([]);
  expect((await cv(d, "approve", job.id, "--revision", "1", "--confirmed-by-user")).code).toBe(0);
  writeFit({ ...fit, checked: "2026-12-01", lines: fit.lines.map((l) => ({ ...l, claims: l.claims.filter((c) => c !== "CLM-GO-01") })) }, d.fitsDir());

  const exported = await cv(d, "export", job.id, "--json");
  expect([exported.code, exported.err]).toEqual([0, ""]);

  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  expect((await cv(d, "draft", "save", job.id, "--file", file("again.json", edit), "--json")).json().draft.revision).toBe(2);
  expect((await cv(d, "review", job.id, "--json")).json().next.step).toBe("fix");
  expect((await cv(d, "approve", job.id, "--revision", "2", "--confirmed-by-user")).code).toBe(1);
});

test("the API adds and takes back a Claim for a job's draft", async () => {
  const d = setup();
  await cv(d, "draft", "new", job.id);
  await withServer(d, async (url) => {
    const add = await fetch(`${url}/api/cv/jobs/${job.id}/claims/CLM-ACME-EMBED-01`, { method: "POST", body: JSON.stringify({ revision: 1 }) });
    expect(add.status).toBe(200);
    expect(((await add.json()) as { draft: { added: string[] } }).draft.added).toEqual(["CLM-ACME-EMBED-01"]);
    const stale = await fetch(`${url}/api/cv/jobs/${job.id}/claims/CLM-ACME-EMBED-01`, { method: "DELETE", body: JSON.stringify({ revision: 1 }) });
    expect(stale.status).toBe(409);
    const del = await fetch(`${url}/api/cv/jobs/${job.id}/claims/CLM-ACME-EMBED-01`, { method: "DELETE", body: JSON.stringify({ revision: 2 }) });
    expect(del.status).toBe(200);
    expect(((await del.json()) as { draft: { added?: string[] } }).draft.added).toBeUndefined();
    expect((await fetch(`${url}/api/cv/jobs/${job.id}/claims/CLM-ACME-EMBED-01`, { method: "PUT", body: "{}" })).status).toBe(405);
  });
});
