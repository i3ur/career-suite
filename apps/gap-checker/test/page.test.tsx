import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { GapApp, Report } from "../src/client/GapApp.tsx";
import type { GapResponse } from "../src/gap-service.ts";

const RESULT: GapResponse = {
  report: {
    postingFound: true,
    summary: "A good fit on APIs, a gap on Go.",
    fewRequirements: false,
    context: [],
    requirements: [
      { requirement: "Built REST APIs", kind: "must", verdict: "strong", reasoning: "Built about 12 internal APIs.", claimIds: ["E1"] },
      { requirement: "Go", kind: "nice", verdict: "gap", reasoning: "No Go in the bank.", claimIds: [] },
    ],
  },
  issues: [{ requirement: "Go", problem: 'verdict "partial" had no valid evidence; set to gap' }],
  stats: { requirements: 2, citations: 1, inventedCitations: 0 },
  mode: "local",
  model: "claude-sonnet-5-5",
  evidence: { E1: "Built about 12 internal APIs" },
  citations: { E1: { id: "CONTRIBUTION-API" } },
  fetched: { url: "https://example.com/job", title: "Engineer at Example", text: "We need APIs.", source: "json-ld" },
};

describe("Gap Checker page", () => {
  test("starts with an empty form and both models", () => {
    const html = renderToStaticMarkup(<GapApp />);
    expect(html).toContain("Check fit");
    expect(html).toContain("Sonnet 5.5");
    expect(html).toContain("Opus 5.5");
    expect(html).toContain('aria-current="page"');
  });

  test("shows a report with verdicts, citations, fixes and what was read", () => {
    const html = renderToStaticMarkup(<Report result={RESULT} />);
    expect(html).toContain("A good fit on APIs, a gap on Go.");
    expect(html).toContain("Strong");
    expect(html).toContain("(nice to have)");
    expect(html).toContain("<code>CONTRIBUTION-API</code> Built about 12 internal APIs");
    expect(html).toContain("fixed 1 problem(s)");
    expect(html).toContain("Engineer at Example");
    expect(html).toContain("structured posting data");
  });
});
