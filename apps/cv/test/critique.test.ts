import { describe, expect, it } from "vitest";
import { applyLevelCheck, levelHeadline, critiqueMarkdown, critiquePrompt, cvFacts, headlineAboveJob, postingTitle, RULES, scoreCritique, titleLevel, visibleText, type CritiqueOutput } from "../src/critique.ts";

const CV = `---
id: CV-ACME-ENGINEER
revision: 2
---

# Alex Example <!-- CLM-PROFILE-NAME-01 -->
**Senior Backend Engineer**
Go · Distributed systems
Berlin, Germany <!-- CLM-PROFILE-LOCATION-01 -->
alex@example.com <!-- CLM-PROFILE-EMAIL-01 -->

## Professional Summary

Backend engineer with 8+ years building payment services. <!-- CLM-SUMMARY-01 -->

## Skills

- Go, PostgreSQL, Kafka <!-- CLM-SKILL-01 -->

## Professional Experience

### Acme Pay — Senior Engineer <!-- ROLE-ACME -->
March 2021–Present

- Cut checkout latency from 900 ms to 250 ms <!-- CLM-A-01 -->
- Responsible for on-call <!-- CLM-A-02 -->

### Old Corp — Engineer <!-- ROLE-OLD -->
2015–2021

- Built the billing exporter <!-- CLM-B-01 -->

### Early Ltd — Intern <!-- ROLE-EARLY -->
2014–2015

## Evidence Map

- summary: CLM-SUMMARY-01

## Gaps

- missing: Kubernetes
`;

const allScores = (score: 0 | 1 | 2, level: "senior" | "other" = "senior"): CritiqueOutput => ({
  level,
  rules: RULES.map((r) => ({ id: r.id, score, quote: "", note: "ok" })),
  parts: [],
  fixes: ["Lead with the payments result"],
});

describe("critique facts", () => {
  it("shows the CV as printed: no front matter, comments or bold", () => {
    const text = visibleText(CV);
    expect(text).not.toContain("CLM-");
    expect(text).not.toContain("revision:");
    expect(text).not.toContain("Evidence Map");
    expect(text).not.toContain("Kubernetes");
    expect(text).toContain("Senior Backend Engineer");
    expect(text.startsWith("# Alex Example")).toBe(true);
  });

  it("counts roles, lines and the headline", () => {
    const facts = cvFacts(visibleText(CV));
    expect(facts.headline).toBe("Senior Backend Engineer");
    expect(facts.summary).toHaveLength(1);
    expect(facts.skills).toEqual(["Go, PostgreSQL, Kafka"]);
    expect(facts.roles.map((r) => [r.heading, r.dates, r.lines.length])).toEqual([
      ["Acme Pay — Senior Engineer", "March 2021–Present", 2],
      ["Old Corp — Engineer", "2015–2021", 1],
      ["Early Ltd — Intern", "2014–2015", 0],
    ]);
  });

  it("gives the judge every rule, the posting, the CV and the counts", () => {
    const prompt = critiquePrompt(visibleText(CV), "Senior Go engineer, payments", cvFacts(visibleText(CV)));
    for (const r of RULES) expect(prompt).toContain(`id="${r.id}"`);
    expect(prompt).toContain("Senior Go engineer, payments");
    expect(prompt).toContain("recent: Acme Pay — Senior Engineer (March 2021–Present): 2 lines, 1 with a number");
    expect(prompt).toContain("1 with a heading only");
  });
});

describe("critique score", () => {
  it("is 10 when every rule holds and 0 when none does", () => {
    expect(scoreCritique(allScores(2)).score).toBe(10);
    expect(scoreCritique(allScores(0)).score).toBe(0);
    expect(scoreCritique(allScores(1)).score).toBe(5);
  });

  it("caps the score when polish fails", () => {
    const out = allScores(2);
    out.rules.find((r) => r.id === "W6")!.score = 0;
    const c = scoreCritique(out);
    expect(c.capped).toBe(true);
    expect(c.score).toBe(6);
  });

  it("leaves senior rules out for other jobs but scores n/a as 0 elsewhere", () => {
    const other = allScores(2, "other");
    other.rules.find((r) => r.id === "R7")!.score = "n/a";
    expect(scoreCritique(other).scores.recent).toBe(10);
    const senior = allScores(2);
    senior.rules.find((r) => r.id === "R7")!.score = "n/a";
    expect(scoreCritique(senior).scores.recent).toBeLessThan(10);
  });

  it("refuses an answer that leaves a rule out", () => {
    const out = allScores(2);
    out.rules = out.rules.filter((r) => r.id !== "T2");
    expect(() => scoreCritique(out)).toThrow(/T2/);
  });

  it("writes a report with the fixes, parts and rules", () => {
    const report = critiqueMarkdown(scoreCritique(allScores(1)), { cv: "CV-ACME-ENGINEER", job: "JOB-ACME-ENGINEER", date: "2026-11-18", revision: 2 });
    expect(report).toContain("revision: 2");
    expect(report).toContain("1. Lead with the payments result");
    expect(report).toContain("| Recent roles (the two latest) | 5 |");
    expect(report).toContain("| T2 Summary leads | 1 |");
  });
});

describe("advice rules", () => {
  it("reports R3 (measured) but leaves it out of the score", () => {
    const out: CritiqueOutput = {
      level: "senior",
      rules: RULES.map((r) => ({ id: r.id, score: r.id === "R3" ? 0 : 2, quote: "", note: "ok" })),
      parts: [],
      fixes: [],
    };
    const c = scoreCritique(out);
    expect(c.scores.recent).toBe(10);
    expect(c.score).toBe(10);
    expect(critiqueMarkdown(c, { cv: "CV-X", job: "JOB-X", date: "2026-11-18" })).toContain("| R3 Measured (advice) | 0 |");
  });
});

describe("headline level (T1)", () => {
  it("reads the highest level a title names", () => {
    expect(titleLevel("Senior/Principal Unity Developer")).toBe(5);
    expect(titleLevel("STAFF UNITY ENGINEER")).toBe(4);
    expect(titleLevel("Unity Technical Lead | Hands-On Engineering Leader")).toBe(4);
    expect(titleLevel("(Senior) Product Engineer")).toBe(3);
    expect(titleLevel("Software Engineer (Early Careers)")).toBe(1);
    expect(titleLevel("Game Developer C# (w/m/x)")).toBeUndefined();
  });

  it("keeps the judge's T1 score for a lead applying to manage a technical team", () => {
    const judged = allScores(2);
    expect(applyLevelCheck(judged, "Game Technology Lead", "R&D Manager – Game Technology")).toEqual(judged);
    expect(headlineAboveJob("Technical Lead", "Engineering Manager")).toBeUndefined();
    expect(headlineAboveJob("Director of Engineering", "Engineering Manager")).toMatch(/above/);
    expect(headlineAboveJob("Engineering Manager", "Senior Engineer")).toMatch(/above/);
    expect(headlineAboveJob("Technical Lead", "Junior Project Manager")).toMatch(/above/);
    expect(titleLevel("Junior Engineering Manager")).toBe(1);
    expect(titleLevel("Senior Engineering Manager")).toBe(4);
    expect(titleLevel("Principal Engineering Manager")).toBe(5);
  });

  it("flags a headline above the job's level", () => {
    expect(headlineAboveJob("STAFF UNITY ENGINEER", "Senior Unity Developer - Core Game Tech")).toMatch(/above the job's level/);
    expect(headlineAboveJob("Unity Technical Lead", "Game Developer C# (w/m/x)")).toMatch(/above/);
    expect(headlineAboveJob("Staff Software Engineer", "Product Engineer")).toMatch(/above/);
  });

  it("allows the same or a lower level, Senior for an unstated one, and a headline with no level", () => {
    expect(headlineAboveJob("LEAD UNITY SOFTWARE ENGINEER | TECHNICAL LEAD", "Lead Unity Software Engineer (Gameplay)")).toBeUndefined();
    expect(headlineAboveJob("Staff Unity Engineer | Technical Lead", "Senior Staff Unity Engineer")).toBeUndefined();
    expect(headlineAboveJob("Principal Unity Engineer", "Senior/Principal Unity Developer")).toBeUndefined();
    expect(headlineAboveJob("Senior Software Engineer", "Forward Deployed Engineer")).toBeUndefined();
    expect(headlineAboveJob("Software Engineer", "(Senior) Product Engineer")).toBeUndefined();
    expect(headlineAboveJob("Unity/C# · Live Mobile Games", "Junior Developer")).toBeUndefined();
  });

  it("finds the headline in a CV exported to text, under the name", () => {
    const text = "ADA EXAMPLE\nSTAFF UNITY ENGINEER\nmail@example.com\nPROFESSIONAL SUMMARY\nLead engineer for ten years.";
    expect(levelHeadline(text, "ADA EXAMPLE")).toBe("STAFF UNITY ENGINEER");
    expect(levelHeadline(text, "Senior Unity Engineer")).toBe("Senior Unity Engineer");
    expect(levelHeadline("Alex Example\nDate of birth: 1983\nSummary\nSenior engineer", "Alex Example")).toBe("Alex Example");
  });

  it("takes the job title from the posting's first line", () => {
    expect(postingTitle("\n# Senior Software Engineer (.NET)\n\nAbout us")).toBe("Senior Software Engineer (.NET)");
  });

  it("sets T1 to 0 and lowers the top score when the headline is above", () => {
    const out = applyLevelCheck(allScores(2), "Staff Engineer", "Senior Engineer");
    const t1 = out.rules.find((r) => r.id === "T1")!;
    expect(t1.score).toBe(0);
    expect(t1.note).toMatch(/above the job's level/);
    expect(scoreCritique(out).scores.top).toBeLessThan(10);
    expect(applyLevelCheck(allScores(2), "Senior Engineer", "Senior Engineer").rules.find((r) => r.id === "T1")!.score).toBe(2);
  });
});
