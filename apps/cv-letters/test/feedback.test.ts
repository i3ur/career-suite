import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { feedbackLines } from "../src/cli.ts";
import { scoreCritique, RULES, type CritiqueOutput } from "../src/critique.ts";
import { runCritique } from "../src/critique-run.ts";
import { feedbackMarkdown, feedbackPrompt, parseFeedback, scoreFeedback, type FeedbackItem, type FeedbackOutput } from "../src/feedback.ts";

const DOC = `# CV feedback

Reasons employers gave. Free text before the first item.

## F1 · Specific "how"
- source: Acme rejection, 2026-01-02
- scope: all
- kind: cv
Each achievement says how the candidate did it,
not only the result.

## F2 · Not consulting
- source: Acme rejection, 2026-01-02
- scope: product startups
- kind: career
Recent roles are product work, not consulting.
`;

const CV = `# Alex Example
Senior Engineer

## Professional Experience

### Acme Pay — Consultant <!-- ROLE-ACME -->
2021–Present

- Reduced crash rate <!-- CLM-A-01 -->
`;

const out = (over: Partial<FeedbackOutput["findings"][number]>[] = []): FeedbackOutput => ({
  findings: [
    { id: "F1", applies: true, why: "Always applies.", verdict: "weak", quote: "Reduced crash rate", fix: "Say how you reduced it.", ...over[0] },
    { id: "F2", applies: true, why: "A product startup.", verdict: "missing", quote: "Acme Pay — Consultant", fix: "Show the product work.", ...over[1] },
  ],
});

describe("feedback doc", () => {
  it("reads each item with its fields and text", () => {
    const items = parseFeedback(DOC);
    expect(items.map((i) => [i.id, i.name, i.scope, i.kind])).toEqual([
      ["F1", 'Specific "how"', "all", "cv"],
      ["F2", "Not consulting", "product startups", "career"],
    ]);
    expect(items[0]!.source).toBe("Acme rejection, 2026-01-02");
    expect(items[0]!.text).toBe("Each achievement says how the candidate did it,\nnot only the result.");
  });

  it("names every bad item", () => {
    const bad = `## F1 · No kind\n- source: x\n- scope: all\nText\n\n## F2 · Bad kind\n- source: x\n- scope: all\n- kind: maybe\nText\n\n## F3 · Empty\n- source: x\n- scope: all\n- kind: cv\n\n## Notes\n`;
    expect(() => parseFeedback(bad)).toThrow(/F1: missing kind; F2: kind must be cv or career, got maybe; F3: says nothing to check; "## Notes"/);
  });

  it("refuses an id used twice", () => {
    expect(() => parseFeedback(`${DOC}\n## F1 · Again\n- source: x\n- scope: all\n- kind: cv\nText\n`)).toThrow(/F1: used twice/);
  });
});

describe("feedback check", () => {
  const items = parseFeedback(DOC);

  it("gives the judge every item with its scope, the posting and the CV", () => {
    const prompt = feedbackPrompt("CV TEXT", "POSTING TEXT", items);
    expect(prompt).toContain('<item id="F2" name="Not consulting" scope="product startups" kind="career">Recent roles are product work, not consulting.</item>');
    expect(prompt).toContain("Each achievement says how the candidate did it, not only the result.");
    expect(prompt).toMatch(/<posting>\nPOSTING TEXT\n<\/posting>/);
    expect(prompt).toMatch(/<cv>\nCV TEXT\n<\/cv>/);
  });

  it("makes an item that does not apply n/a, whatever the judge said", () => {
    const f = scoreFeedback(out([{}, { applies: false, why: "A consultancy.", verdict: "missing" }]), items);
    expect(f.findings.map((x) => x.verdict)).toEqual(["weak", "n/a"]);
    expect(f.findings[1]).toMatchObject({ quote: "", fix: "", why: "A consultancy." });
  });

  it("refuses an answer that leaves an item out", () => {
    expect(() => scoreFeedback({ findings: [out().findings[0]!] }, items)).toThrow(/left out item F2/);
  });

  it("reports items that apply first, with their kind, and the rest after", () => {
    const f = scoreFeedback(out([{ verdict: "ok", quote: "", fix: "" }, {}]), items);
    const lines = feedbackMarkdown(f);
    const rows = lines.filter((l) => l.startsWith("| F"));
    expect(rows[0]).toBe('| F2 Not consulting | missing | career fact | "Acme Pay — Consultant" | Show the product work. |');
    expect(rows[1]).toBe('| F1 Specific "how" | ok | fix in CV |  | Always applies. |');
    expect(feedbackMarkdown({ skipped: "--no-feedback" })).toContain("Not checked: --no-feedback.");
  });

  it("lists the open items for the command's text", () => {
    expect(feedbackLines(scoreFeedback(out(), items))).toEqual([
      "Employer feedback: 2 of 2 applying items to fix",
      '- F1 Specific "how" (weak, fix in CV): Say how you reduced it.',
      "- F2 Not consulting (missing, career fact): Show the product work.",
    ]);
  });
});

describe("critique run with feedback", () => {
  const all2: CritiqueOutput = {
    level: "senior",
    rules: RULES.map((r) => ({ id: r.id, score: 2 as const, quote: "", note: "ok" })),
    parts: [],
    fixes: ["One"],
  };
  const setup = (doc?: string) => {
    const dir = mkdtempSync(join(tmpdir(), "critique-feedback-"));
    writeFileSync(join(dir, "cv.md"), CV);
    writeFileSync(join(dir, "posting.md"), "Senior Engineer at Startup\n\nBuild the product.");
    if (doc !== undefined) writeFileSync(join(dir, "feedback.md"), doc);
    return dir;
  };
  const run = (dir: string, more: Partial<Parameters<typeof runCritique>[0]> = {}) => {
    const seen: { items?: FeedbackItem[]; posting?: string } = {};
    const p = runCritique({
      target: join(dir, "cv.md"),
      posting: join(dir, "posting.md"),
      out: join(dir, "report.md"),
      cvsDir: join(dir, "cvs"),
      jobsDir: join(dir, "jobs"),
      feedbackFile: join(dir, "feedback.md"),
      model: "claude-opus-5-5",
      today: "2026-12-10",
      critique: async () => scoreCritique(all2),
      feedback: async (o) => {
        seen.items = [...o.items];
        seen.posting = o.posting;
        return scoreFeedback(out(), o.items);
      },
      ...more,
    });
    return { p, seen };
  };

  it("checks the CV against the doc and adds the section and version to the report", async () => {
    const dir = setup(DOC);
    const { p, seen } = run(dir);
    const r = await p;
    expect(seen.items?.map((i) => i.id)).toEqual(["F1", "F2"]);
    expect(seen.posting).toContain("Build the product.");
    const report = readFileSync(join(dir, "report.md"), "utf8");
    expect(report).toMatch(/\nfeedback: f1\n---/);
    expect(report).toContain("## Employer feedback");
    expect(report.indexOf("## Rules")).toBeLessThan(report.indexOf("## Employer feedback"));
    expect(r.critique.score).toBe(10);
  });

  it("skips the pass without a doc, or with --no-feedback, and says so", async () => {
    const none = await run(setup()).p;
    expect(none.feedback).toEqual({ skipped: "the CV feedback doc (cv-letters/cv-feedback.md) has no items" });
    expect(none.report).not.toContain("feedback: f1");
    expect(none.report).toContain("Not checked: the CV feedback doc");
    const off = run(setup(DOC), { noFeedback: true });
    expect((await off.p).feedback).toEqual({ skipped: "--no-feedback" });
    expect(off.seen.items).toBeUndefined();
  });
});
