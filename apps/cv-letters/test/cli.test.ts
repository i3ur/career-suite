import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readVersion, writeFit, writeJob } from "@career/core";
import { expect, test } from "vitest";
import { runCv, type CvCliDeps } from "../src/cli.ts";
import { deps, fit, job } from "./helpers.ts";

/** Runs one command, as `npm run cv -- …` would. */
async function cv(d: CvCliDeps, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCv(argv, d, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n"), json: () => JSON.parse(out.join("\n")) };
}

const tmp = mkdtempSync(join(tmpdir(), "cv-cli-"));
function file(name: string, value: unknown): string {
  const path = join(tmp, name);
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  return path;
}

test("usage: an unknown command or a missing argument prints the command list", async () => {
  const d = deps();
  for (const argv of [[], ["nope"], ["draft", "show"], ["file", job.id], ["--bad-flag"]]) {
    const r = await cv(d, ...argv);
    expect(r.code, argv.join(" ")).toBe(2);
    expect(r.err).toContain("Usage: npm run cv -- <command>");
  }
});

test("a CV from draft to sent: --json views with next, --edit round trip, the app's gates and messages", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  mkdirSync(join(d.applicationsDir!(), "acme"), { recursive: true });

  // No fit yet: the app's message, as JSON on stdout and text on stderr.
  const nofit = await cv(d, "draft", "new", job.id, "--json");
  expect([nofit.code, nofit.json()]).toEqual([1, { error: "Check the fit first: a draft uses only the Claims the check matched.", status: 409 }]);
  expect(nofit.err).toBe("Check the fit first: a draft uses only the Claims the check matched.");
  writeFit(fit, d.fitsDir());
  expect((await cv(d, "draft", "show", job.id, "--json")).json()).toEqual({ error: `${job.id} has no draft yet.`, status: 404 });

  const drafted = (await cv(d, "draft", "new", job.id, "--json")).json();
  expect(drafted.draft.revision).toBe(1);
  expect(drafted.next).toEqual({ step: "review", reason: "Revision 1 has no review yet." });
  expect((await cv(d, "draft", "new", job.id)).err).toBe("This CV already has a draft. Draft again only to replace it and lose your edits.");

  // --edit prints the body draft save takes; change one Role's bullets and save it back.
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  expect(Object.keys(edit)).toEqual(["revision", "draft"]);
  expect(edit.revision).toBe(1);
  edit.draft.roles["ROLE-ACME-2020"] = [{ text: "Wrote Go services", claims: ["CLM-GO-01"] }, { text: "Go services, led", claims: ["CLM-GO-01"] }];
  const saved = (await cv(d, "draft", "save", job.id, "--file", file("edit.json", edit), "--json")).json();
  expect(saved.draft.revision).toBe(2);
  expect(saved.draft.roles[0].bullets).toHaveLength(2);
  // The same file again is out of date.
  expect((await cv(d, "draft", "save", job.id, "--file", file("edit.json", edit))).err).toBe("The draft changed since this page loaded it. Reload to see it.");

  const reviewed = (await cv(d, "review", job.id, "--json")).json();
  expect(reviewed.review).toMatchObject({ revision: 2, result: "blocked", code: [], judge: [{ at: "role.ROLE-ACME-2020.1" }] });
  expect(reviewed.next).toMatchObject({ step: "approve", user: true });
  expect(reviewed.next.reason).toContain("role.ROLE-ACME-2020.1");

  // Approve is the user's: refused without --confirmed-by-user, and nothing is written.
  const asked = await cv(d, "approve", job.id, "--revision", "2", "--json");
  expect(asked.code).toBe(1);
  expect(asked.json()).toEqual({
    error: "Ask the user first: this is the user's own decision. Run it only after the user says so in chat, with --confirmed-by-user.",
    status: 403,
  });
  expect(readVersion("CV-ACME-LEAD", 2, d.cvsDir())).toBeUndefined();
  // Then the app's own gates.
  expect((await cv(d, "approve", job.id, "--confirmed-by-user")).err).toBe("Say which revision: the page sends the one it shows.");
  expect((await cv(d, "approve", job.id, "--revision", "1", "--confirmed-by-user")).err).toBe("The draft changed since this page loaded it. Reload to see it.");
  expect((await cv(d, "approve", job.id, "--revision", "two", "--confirmed-by-user")).err).toBe("--revision must be a revision number (1, 2, …).");
  expect((await cv(d, "approve", job.id, "--revision", "2", "--confirmed-by-user")).err).toBe(
    "The judge flagged 1 line: fix it, or accept each flag you disagree with (role.ROLE-ACME-2020.1).",
  );
  expect((await cv(d, "export", job.id)).err).toBe("Approve revision 2 first: export renders only an approved revision.");
  const approved = (await cv(d, "approve", job.id, "--revision", "2", "--accept", "role.ROLE-ACME-2020.1", "--confirmed-by-user", "--json")).json();
  expect(approved.versions.map((v: { revision: number }) => v.revision)).toEqual([2]);
  expect(approved.next).toEqual({ step: "export", reason: "Revision 2 is approved but not exported." });

  expect((await cv(d, "file", job.id, "pdf")).err).toBe("This CV hasn't been exported yet.");
  const exported = (await cv(d, "export", job.id, "--json")).json();
  expect(exported.export).toMatchObject({ revision: 2, template: "ats" });
  expect(exported.next).toMatchObject({ step: "sent", user: true });
  const pdf = (await cv(d, "file", job.id, "pdf", "--json")).json();
  expect(pdf).toEqual({ path: join(d.cvsDir(), "CV-ACME-LEAD.pdf"), name: "Ada_Example_Acme_Lead_CV.pdf" });
  expect((await cv(d, "file", job.id, "pdf")).out).toBe(pdf.path);
  expect((await cv(d, "file", job.id, "txt")).err).toBe("Say docx or pdf.");

  expect((await cv(d, "applications", "--json")).json()).toEqual({ applications: ["acme"] });
  expect((await cv(d, "sent", job.id, "--revision", "2")).code).toBe(1);
  const sent = (await cv(d, "sent", job.id, "--revision", "2", "--application", "acme", "--confirmed-by-user", "--json")).json();
  expect(sent.versions[0]).toMatchObject({ revision: 2, sent: "2026-11-18", application: "acme" });
  expect(sent.next).toEqual({ step: "done", reason: "Revision 2 was sent on 2026-11-18." });
  const kept = (await cv(d, "version-file", job.id, "2", "pdf", "--json")).json();
  expect(existsSync(kept.path)).toBe(true);
  expect(kept.name).toBe("Ada_Example_Acme_Lead_CV_r2.pdf");

  // Text output: a short summary with the next step.
  expect((await cv(d, "draft", "show", job.id)).out).toContain("Next: done. Revision 2 was sent on 2026-11-18.");
  const view = (await cv(d, "job", job.id, "--json")).json();
  expect(view.draft).toMatchObject({ revision: 2 });
  expect((await cv(d, "jobs", "--json")).json().jobs.map((j: { id: string }) => j.id)).toEqual([job.id]);
  expect((await cv(d, "templates", "--json")).json()).toMatchObject({ default: "ats" });
  expect((await cv(d, "setups", "--json")).json()).toEqual({ setups: [] });
});

test("learn: listing is free; accept and decline are the user's", async () => {
  const d = deps();
  expect((await cv(d, "learn", "--json")).json()).toEqual({ proposals: [] });
  for (const decision of ["accept", "decline"]) {
    expect((await cv(d, "learn", decision, "L-abc123")).err).toContain("Ask the user first");
    expect((await cv(d, "learn", decision, "L-abc123", "--confirmed-by-user", "--json")).json()).toEqual({ error: "No open proposal L-abc123.", status: 404 });
  }
});
