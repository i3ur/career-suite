import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeJob } from "@career/core";
import { checkSavedJob } from "@career/gap-checker";
import { expect, test } from "vitest";
import { locations } from "../src/v3/store.ts";
import { approveWordings, contribution, cv, date, deps, job, jsonFile, role, text, wording } from "./helpers.ts";

test("usage: an unknown command, option or a missing argument prints the command list", async () => {
  const d = deps();
  for (const argv of [[], ["nope"], ["draft", "show"], ["file", job.id], ["--bad-flag"], ["setup", "extract"], ["wordings", "--v3"]]) {
    const r = await cv(d, ...argv);
    expect(r.code, argv.join(" ")).toBe(2);
    expect(r.err).toContain("Usage: npm run cv -- <command>");
  }
});

test("a CV from draft to sent: --json views with next, --edit round trip, the gates and messages", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  const overclaim = "Implemented a retry policy.";
  approveWordings([wording, { ...wording, id: "WORDING-OVERCLAIM", text: overclaim }], d);
  const folder = join(d.applicationsDir!(), "acme");
  mkdirSync(folder, { recursive: true });

  // No fit yet: the message, as JSON on stdout and text on stderr.
  const nofit = await cv(d, "draft", "new", job.id, "--json");
  expect([nofit.code, nofit.json()]).toEqual([1, { error: "Run a fresh Fit check before selecting CV lines.", status: 409 }]);
  expect(nofit.err).toBe("Run a fresh Fit check before selecting CV lines.");
  await checkSavedJob({ job: job.id }, d);
  expect((await cv(d, "draft", "show", job.id, "--json")).json()).toEqual({ error: `${job.id} has no draft yet.`, status: 404 });

  const drafted = (await cv(d, "draft", "new", job.id, "--json")).json();
  expect(drafted.draft.revision).toBe(1);
  expect(drafted.next).toEqual({ step: "review", reason: "Revision 1 has no current review." });
  expect((await cv(d, "draft", "new", job.id)).err).toContain("already has a Draft");

  // --edit prints the body draft save takes; change the Role's bullets and save it back.
  const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
  expect(Object.keys(edit)).toEqual(["revision", "revisionToken", "draft"]);
  edit.draft.roles[role] = [{ text, claims: [contribution] }, { text: overclaim, claims: [contribution] }];
  const file = jsonFile(edit);
  expect((await cv(d, "draft", "save", job.id, "--file", file, "--json")).json().draft.revision).toBe(2);
  // The same file again is out of date.
  expect((await cv(d, "draft", "save", job.id, "--file", file)).err).toBe("The Draft changed. Reload the current Revision.");

  const flagged = `role.${role}.1`;
  const reviewed = (await cv(d, "review", job.id, "--json")).json();
  expect(reviewed.review).toMatchObject({ revision: 2, result: "blocked", code: [], judge: [{ at: flagged }] });
  expect(reviewed.next).toMatchObject({ step: "approve", user: true });
  expect(reviewed.next.reason).toContain(flagged);

  // Approve is the user's: refused without --confirmed-by-user, and nothing is written.
  const asked = await cv(d, "approve", job.id, "--revision", "2", "--json");
  expect([asked.code, asked.json()]).toEqual([1, {
    error: "Ask the user first: this is the user's own decision. Run it only after the user says so in chat, with --confirmed-by-user.",
    status: 403,
  }]);
  expect(existsSync(locations(d).revisions(job.id))).toBe(false);
  // Then the app's own gates.
  const approve = (...rest: string[]) => cv(d, "approve", job.id, ...rest, "--confirmed-by-user");
  expect((await approve()).err).toBe("The Draft changed. Reload the current Revision.");
  expect((await approve("--revision", "1")).err).toBe("The Draft changed. Reload the current Revision.");
  expect((await approve("--revision", "two")).err).toBe("--revision must be a revision number (1, 2, …).");
  expect((await approve("--revision", "2")).err).toBe("Resolve each Judge flag before approving.");
  expect((await cv(d, "export", job.id)).err).toBe("Approve this Revision and its template before export.");
  const approved = (await approve("--revision", "2", "--accept", flagged, "--json")).json();
  expect(approved.versions).toEqual([expect.objectContaining({ revision: 2, approved: date, accepted: [expect.objectContaining({ at: flagged })] })]);
  expect(approved.next.step).toBe("export");

  expect((await cv(d, "file", job.id, "pdf")).err).toBe("This Revision has no saved export.");
  const exported = (await cv(d, "export", job.id, "--json")).json();
  expect(exported.export).toMatchObject({ revision: 2, template: "ats" });
  expect(exported.next).toMatchObject({ step: "sent", user: true });
  const pdf = (await cv(d, "file", job.id, "pdf", "--json")).json();
  expect(pdf.name).toBe("Alex_Example_Acme_Lead_CV_r2.pdf");
  expect((await cv(d, "file", job.id, "pdf")).out).toBe(pdf.path);
  expect((await cv(d, "file", job.id, "txt")).err).toBe("Say docx or pdf.");

  expect((await cv(d, "applications", "--json")).json()).toEqual({ applications: ["acme"] });
  expect((await cv(d, "sent", job.id, "--revision", "2")).code).toBe(1);
  expect((await cv(d, "sent", job.id, "--revision", "2", "--application", "nope", "--confirmed-by-user")).code).toBe(1);
  const sent = (await cv(d, "sent", job.id, "--revision", "2", "--application", "acme", "--confirmed-by-user", "--json")).json();
  expect(sent.versions[0]).toMatchObject({ revision: 2, sent: date, application: "acme" });
  expect(sent.next).toEqual({ step: "done", reason: `Revision 2 was sent on ${date}.` });
  expect((await cv(d, "version-file", job.id, "2", "pdf")).out).toBe(pdf.path);
  const accepted = readFileSync(join(folder, "accepted"), "utf8");
  expect(accepted).toContain("kind: cv-accepted\nrevision: 2\n");
  expect(readFileSync(join(folder, /cv: (.*)/.exec(accepted)![1]!), "utf8")).toBe(readFileSync(pdf.path, "utf8"));

  // Text output: a short summary with the next step.
  expect((await cv(d, "draft", "show", job.id)).out).toContain(`Next: done. Revision 2 was sent on ${date}.`);
  expect((await cv(d, "job", job.id, "--json")).json().draft).toMatchObject({ revision: 2 });
  expect((await cv(d, "jobs", "--json")).json().jobs.map((j: { id: string }) => j.id)).toEqual([job.id]);
  expect((await cv(d, "templates", "--json")).json()).toMatchObject({ default: "ats" });
  expect((await cv(d, "setups", "--json")).json()).toEqual({ setups: [] });
});

test("export never replaces another file in the application folder, and a failed render leaves nothing behind", async () => {
  const d = deps();
  writeJob(job, d.jobsDir());
  approveWordings([wording, { ...wording, id: "WORDING-FAIL", text: "FAIL" }], d);
  await checkSavedJob({ job: job.id }, d);
  const folder = join(d.applicationsDir!(), "acme");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Alex_Example_Acme_Lead_CV.docx"), "made by hand");
  await cv(d, "draft", "new", job.id);
  const ready = async (line: string) => {
    const edit = (await cv(d, "draft", "show", job.id, "--edit", "--json")).json();
    edit.draft.roles[role] = [{ text: line, claims: [contribution] }];
    await cv(d, "draft", "save", job.id, "--file", jsonFile(edit));
    await cv(d, "review", job.id);
    expect((await cv(d, "approve", job.id, "--revision", String(edit.revision + 1), "--confirmed-by-user")).code).toBe(0);
    return cv(d, "export", job.id);
  };
  expect((await ready(text)).code).toBe(0);
  expect(readFileSync(join(folder, "Alex_Example_Acme_Lead_CV.docx"), "utf8")).toBe("made by hand");
  expect(readdirSync(folder).sort()).toEqual(["Alex_Example_Acme_Lead_CV.docx", "Alex_Example_Acme_Lead_CV.pdf", "Alex_Example_Acme_Lead_CV_r2.docx"]);

  const failed = await ready("FAIL");
  expect([failed.code, failed.err]).toEqual([1, expect.stringContaining("renderer failed")]);
  expect(readdirSync(locations(d).revision(job.id, 3))).toEqual(["approved.json"]);
  expect((await cv(d, "version-file", job.id, "2", "pdf")).code).toBe(0);
});

test("learn: listing is free; accept and decline are the user's", async () => {
  const d = deps();
  expect((await cv(d, "learn", "--json")).json()).toEqual({ proposals: [] });
  for (const decision of ["accept", "decline"]) {
    expect((await cv(d, "learn", decision, "L-abc123")).err).toContain("Ask the user first");
    expect((await cv(d, "learn", decision, "L-abc123", "--confirmed-by-user", "--json")).json()).toMatchObject({ status: 409 });
  }
});
