import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { checkCitations } from "../src/citations.ts";
import { createGapServer } from "../src/server.ts";
import { checkGaps, GapError, type GapDeps } from "../src/service.ts";
import { isStructuredModel } from "../src/structured.ts";
import { GO_BANK as bank } from "./helpers.ts";

const POSTING = "We are hiring a backend engineer. You know Go and Kubernetes and like small teams.";

const deps = (found = true): GapDeps => ({
  loadBank: () => bank,
  generate: async (b, _posting, model) => ({
    ...checkCitations(
      {
        postingFound: found,
        fewRequirements: false,
        context: [],
        summary: found ? "Good fit." : "A job list.",
        requirements: found
          ? [
              { requirement: "Go", kind: "must", verdict: "strong", reasoning: "You used Go.", claimIds: ["E1"] },
              { requirement: "Kubernetes", kind: "must", verdict: "partial", reasoning: "", claimIds: ["E99"] },
            ]
          : [],
      },
      b,
    ),
    model,
  }),
  fetchUrl: async (url) => ({ url: url.href, text: POSTING, source: "page-text" }),
  readFile: async (path) => ({ url: path, text: POSTING, source: "file" }),
});

describe("checkGaps", () => {
  test("returns the checked report with the text of each cited fact", async () => {
    const result = await checkGaps({ posting: POSTING }, deps());
    expect(result.evidence).toEqual({ E1: "Wrote services in Go" });
    expect(result.citations).toEqual({ E1: { id: "CONTRIBUTION-GO" } });
    expect(result.report.requirements[1]!.verdict).toBe("gap");
    expect(result.stats.inventedCitations).toBe(1);
    expect(result.model).toBe("claude-opus-5-5");
  });

  test("fetches a URL", async () => {
    const result = await checkGaps({ posting: "https://example.com/job", model: "claude-opus-5-5" }, deps());
    expect(result.fetched?.source).toBe("page-text");
    expect(result.model).toBe("claude-opus-5-5");
  });

  test("refuses Sonnet, which stays available to other apps' structured calls", async () => {
    await expect(checkGaps({ posting: POSTING, model: "claude-sonnet-5-5" }, deps())).rejects.toThrow("Unknown model");
    expect(isStructuredModel("claude-sonnet-5-5")).toBe(true);
  });

  test.each([
    [{ posting: POSTING, model: "gpt" }, 400],
    [{ posting: 1 }, 400],
    [{ posting: "too short" }, 400],
    [{ posting: "x".repeat(30_001) }, 400],
  ])("rejects bad input %#", async (request, status) => {
    await expect(checkGaps(request, deps())).rejects.toMatchObject({ status });
  });

  test("422 when the text is not a posting", async () => {
    const error = await checkGaps({ posting: POSTING }, deps(false)).catch((e: GapError) => e);
    expect(error).toBeInstanceOf(GapError);
    expect((error as GapError).status).toBe(422);
    expect((error as GapError).message).toContain("No job posting found. A job list.");
  });
});

describe("HTTP server", () => {
  const server = createGapServer(deps());
  let base = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test("POST /report", async () => {
    const res = await fetch(`${base}/report`, { method: "POST", body: JSON.stringify({ posting: POSTING }) });
    expect(res.status).toBe(200);
    expect((await res.json()).evidence["E1"]).toBe("Wrote services in Go");
  });

  test("errors keep their status", async () => {
    const res = await fetch(`${base}/report`, { method: "POST", body: "{not json" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Request body is not JSON.");
  });

  test("GET /bank and /health", async () => {
    const bankRes = await (await fetch(`${base}/bank`)).json();
    expect(bankRes.facts).toEqual([{ label: "E1" }]);
    expect(bankRes.rendered).toContain("[E1] ");
    expect(bankRes.rendered).not.toContain("CONTRIBUTION-GO");
    const health = await (await fetch(`${base}/health`)).json();
    expect(health.ok).toBe(true);
  });
});
