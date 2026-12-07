import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { courtesyLine, letterCodeCheck, readExport, readLetterVersion, writeFit, writeJob, type LetterDraft, type Motivation } from "@career/core";
import { expect, test } from "vitest";
import type { CvDeps } from "../src/api.ts";
import { LETTER_JUDGE_INSTRUCTIONS, letterLinesToJudge, writerPrompt } from "../src/letter.ts";
import type { LetterView, MotivationsResponse } from "../src/view.ts";
import { bankV2, deps, fit, job, withServer } from "./helpers.ts";

const motivation: Motivation = {
  id: "MOT-ACME-LEAD",
  job: job.id,
  company: "Acme",
  created: "2026-11-18",
  edited: "2026-11-18",
  text: "I have paid with Acme for 3 years and want to make its checkout faster.",
};

/** A letter citing the motivation and the Go Claim, with courtesy lines. */
function letter(body: LetterDraft["body"]): LetterDraft {
  return {
    id: "LETTER-ACME-LEAD",
    job: job.id,
    fit: fit.checked,
    motivation: motivation.edited,
    relocation: false,
    revision: 1,
    created: "2026-11-18",
    edited: "2026-11-18",
    header: [{ text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] }],
    body,
  };
}

test("courtesy lines need no source; anything else does", () => {
  for (const ok of ["Dear Acme team,", "Best regards,", "Ada Example", "I look forward to hearing from you.", "I've attached my CV and would welcome a conversation."])
    expect(courtesyLine(ok, "Ada Example"), ok).toBe(true);
  for (const no of ["I love Acme.", "I look forward to joining Acme in 2027.", "I look forward to working with Kubernetes."])
    expect(courtesyLine(no, "Ada Example"), no).toBe(false);
});

test("the code check: sources, the fit and numbers", () => {
  const allowed = new Set(["CLM-PROFILE-NAME-01", "CLM-GO-01"]);
  const l = letter([
    { text: "Dear Acme team,", claims: [] },
    { text: "I have paid with Acme for 3 years.", claims: ["MOT-ACME-LEAD"] },
    { text: "I wrote Go services for 5 years.", claims: ["CLM-GO-01"] },
    { text: "I took an AWS course.", claims: ["CLM-AWS-01"] },
    { text: "I love Acme.", claims: [] },
    { text: "I also like Initech.", claims: ["MOT-INITECH-DEV"] },
    { text: "Best regards,", claims: [] },
    { text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] },
  ]);
  expect(letterCodeCheck(l, bankV2, allowed, motivation).map((f) => [f.at, f.code])).toEqual([
    ["body.2", "number"],
    ["body.3", "not-in-fit"],
    ["body.4", "no-claim"],
    ["body.5", "unknown-id"],
  ]);
  // Without the motivation saved, citing it is an error too.
  expect(letterCodeCheck(l, bankV2, allowed).find((f) => f.at === "body.1")?.code).toBe("unknown-id");
});

test("the judge reads the paragraphs, not the greeting, sign-off or copied wordings", () => {
  const l = letter([
    { text: "Dear Acme team,", claims: [] },
    { text: "I want to make Acme's checkout faster.", claims: ["MOT-ACME-LEAD"] },
    { text: "Wrote Go services", claims: ["CLM-GO-01"] },
    { text: "I wrote Go services at Acme.", claims: ["CLM-GO-01"] },
    { text: "I look forward to hearing from you.", claims: [] },
    { text: "Best regards,", claims: [] },
    { text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] },
  ]);
  expect(letterLinesToJudge(l, bankV2).map((x) => x.at)).toEqual(["body.1", "body.3", "body.4"]);
  expect(LETTER_JUDGE_INSTRUCTIONS).toContain("You check a cover letter for faithfulness");
  expect(LETTER_JUDGE_INSTRUCTIONS).toContain("motivation (id MOT-…)");
});

test("the writer sees the motivation, the fit's requirements and only the fit's Claims", () => {
  const prompt = writerPrompt({ job, fit }, motivation, bankV2);
  expect(prompt).toContain('<requirement id="R1" need="must" fit="strong" claims="CLM-GO-01">Go</requirement>');
  expect(prompt).not.toContain('id="R3"');
  expect(prompt).toContain("make its checkout faster");
  expect(prompt).toContain('<claim id="CLM-GO-01">');
  expect(prompt).not.toContain("CLM-PROFILE-NAME-01");
});

test("letter: motivation, agent draft, edit, review, approve, export and sent", async () => {
  const d: CvDeps = {
    ...deps(),
    // The agent: one motivation paragraph, one fit paragraph (with a Claim it may not cite), a closing.
    writer: async () => ({
      paragraphs: [
        { text: "I have paid with Acme for 3 years and want to make its checkout faster.", cites: ["MOTIVATION"] },
        { text: "I wrote Go services at Acme.", cites: ["CLM-GO-01", "CLM-K8S-01"] },
        { text: "I look forward to hearing from you.", cites: [] },
      ],
      model: "fake",
    }),
    // Flags every paragraph that says "led".
    letterJudge: async (l, b) => {
      const lines = letterLinesToJudge(l, b);
      return { findings: lines.filter((x) => x.text.includes("led")).map((x) => ({ at: x.at, text: x.text, reason: "Adds 'led'." })), judged: lines.length, model: "fake" };
    },
  };
  writeJob(job, d.jobsDir());
  mkdirSync(join(d.applicationsDir!(), "acme"), { recursive: true });
  await withServer(d, async (url) => {
    const call = (path: string, method: string, body?: unknown) =>
      fetch(`${url}/api/cv/jobs/${job.id}/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const error = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];

    expect(((await (await call("letter", "GET")).json()) as LetterView).letter).toBeUndefined();
    // No fit, then no motivation: nothing to draft from.
    expect((await call("letter", "POST", {})).status).toBe(409);
    writeFit(fit, d.fitsDir());
    expect(await error(await call("letter", "POST", {}))).toEqual([409, "Write your motivation for this job first: the letter starts from it."]);

    expect((await call("motivation", "PUT", { text: "  " })).status).toBe(400);
    const withMot = (await (await call("motivation", "PUT", { text: motivation.text })).json()) as LetterView;
    expect(withMot.motivation).toEqual(motivation);
    const list = (await (await fetch(`${url}/api/cv/motivations`)).json()) as MotivationsResponse;
    expect(list.motivations.map((m) => [m.id, m.title, m.letter])).toEqual([["MOT-ACME-LEAD", "Lead · Acme", undefined]]);

    const drafted = await call("letter", "POST", {});
    expect(drafted.status).toBe(201);
    const view = (await drafted.json()) as LetterView;
    expect(view.letter!.body).toEqual([
      { text: "Dear Acme team,", claims: [] },
      { text: "I have paid with Acme for 3 years and want to make its checkout faster.", claims: ["MOT-ACME-LEAD"] },
      // CLM-K8S-01 is not a Claim the fit allows: dropped.
      { text: "I wrote Go services at Acme.", claims: ["CLM-GO-01"] },
      { text: "I look forward to hearing from you.", claims: [] },
      { text: "Best regards,", claims: [] },
      { text: "Ada Example", claims: ["CLM-PROFILE-NAME-01"] },
    ]);
    expect(view.issues).toEqual([]);
    expect(readFileSync(join(d.lettersDir(), "LETTER-ACME-LEAD.md"), "utf8")).toContain(
      "# Ada Example <!-- CLM-PROFILE-NAME-01 -->\n\nDear Acme team,\n\nI have paid with Acme for 3 years and want to make its checkout faster. <!-- MOT-ACME-LEAD -->",
    );
    expect((await call("letter", "POST", {})).status).toBe(409);

    const save = (revision: number, line: string, claims = ["CLM-GO-01"]) =>
      call("letter", "PUT", { revision, letter: { header: view.letter!.header, body: [{ text: "Dear Acme team,", claims: [] }, { text: line, claims }] } });
    // A Claim outside the fit is refused; a stale revision too.
    expect((await save(1, "I took an AWS course.", ["CLM-AWS-01", "CLM-NOPE-01"])).status).toBe(400);
    expect((await save(7, "I wrote Go services.")).status).toBe(409);

    const flagged = (await (await save(1, "I led Go services.")).json()) as LetterView;
    expect(flagged.letter!.revision).toBe(2);
    expect(await error(await call("letter/approve", "POST", { revision: 2 }))).toEqual([409, "Review revision 2 first: approving needs its review."]);
    const reviewed = (await (await call("letter/review", "POST", {})).json()) as LetterView;
    expect(reviewed.review).toMatchObject({ id: "REVIEW-ACME-LEAD", cv: "LETTER-ACME-LEAD", revision: 2, result: "blocked", judged: 1 });
    expect(readFileSync(join(d.lettersDir(), "REVIEW-ACME-LEAD.md"), "utf8")).toContain("kind: letter-review");
    expect((await call("letter/approve", "POST", { revision: 2 })).status).toBe(409);
    const approved = (await (await call("letter/approve", "POST", { revision: 2, accept: ["body.1"] })).json()) as LetterView;
    expect(approved.versions.map((v) => [v.id, v.accepted.length])).toEqual([["LETTER-ACME-LEAD-r2", 1]]);
    expect(readLetterVersion("LETTER-ACME-LEAD", 2, d.lettersDir())!.draft.body[1]!.text).toBe("I led Go services.");

    expect(await error(await call("letter/sent", "POST", { revision: 2 }))).toEqual([409, "Export revision 2 first: marking it sent keeps the files you sent."]);
    const exported = (await (await call("letter/export", "POST", { revision: 2 })).json()) as LetterView;
    expect(exported.export).toMatchObject({ id: "EXPORT-ACME-LEAD", cv: "LETTER-ACME-LEAD", revision: 2, template: "letter" });
    // Export puts both files into the job's application folder too.
    const folder = join(d.applicationsDir!(), "acme");
    expect(readExport(job.id, d.lettersDir())).toMatchObject({ application: "acme", copied: ["Ada_Example_Acme_Lead_Letter.docx", "Ada_Example_Acme_Lead_Letter.pdf"] });
    const pdf = await call("letter/export/pdf", "GET");
    expect(pdf.headers.get("content-disposition")).toBe('attachment; filename="Ada_Example_Acme_Lead_Letter.pdf"');
    // The renderer gets the letter without its sources.
    const text = await pdf.text();
    expect(text).toContain("# Ada Example\n\nDear Acme team,\n\nI led Go services.\n");
    expect(text).not.toContain("<!--");

    const sent = (await (await call("letter/sent", "POST", { revision: 2, application: "acme" })).json()) as LetterView;
    expect(sent.versions[0]).toMatchObject({ sent: "2026-11-18", application: "acme" });
    expect(readFileSync(join(folder, "Ada_Example_Acme_Lead_Letter.pdf"), "utf8")).toBe(text);
    // The CV's accepted pointer is not the letter's to write.
    expect(existsSync(join(folder, "accepted"))).toBe(false);
    expect((await call("letter/versions/2/pdf", "GET")).headers.get("content-disposition")).toBe('attachment; filename="Ada_Example_Acme_Lead_Letter_r2.pdf"');

    const after = (await (await fetch(`${url}/api/cv/motivations`)).json()) as MotivationsResponse;
    expect(after.motivations[0]!.letter).toBe(true);
    const jobView = (await (await fetch(`${url}/api/cv/jobs/${job.id}`)).json()) as { letter?: { revision: number } };
    expect(jobView.letter?.revision).toBe(2);
  });
});
