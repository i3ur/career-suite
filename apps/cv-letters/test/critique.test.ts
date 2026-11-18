import { describe, expect, it } from "vitest";
import { critiqueMarkdown, critiquePrompt, cvFacts, RULES, scoreCritique, visibleText, type CritiqueOutput } from "../src/critique.ts";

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
