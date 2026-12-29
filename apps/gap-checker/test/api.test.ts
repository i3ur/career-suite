import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { handleGapApi, ServiceError, type GapDeps, type GapResponse } from "../src/index.ts";

const RESPONSE: GapResponse = {
  report: { postingFound: true, summary: "Fits.", fewRequirements: false, requirements: [], context: [] },
  issues: [],
  stats: { requirements: 0, citations: 0, inventedCitations: 0 },
  evidence: {},
  citations: {},
};

let server: Server | undefined;
afterEach(() => server?.close());

async function serve(deps: GapDeps): Promise<string> {
  server = createServer((req, res) => {
    void handleGapApi(req, res, new URL(req.url ?? "/", "http://x").pathname, deps).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

const post = (url: string, body: unknown) =>
  fetch(`${url}/api/gap/report`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("/api/gap", () => {
  test("passes a posting and model on to the service", async () => {
    const calls: unknown[] = [];
    const url = await serve({ report: async (posting, model) => (calls.push([posting, model]), RESPONSE) });
    const res = await post(url, { posting: "A job", model: "claude-opus-5-5" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESPONSE);
    expect(calls).toEqual([["A job", "claude-opus-5-5"]]);
  });

  test("refuses an empty posting without calling the service", async () => {
    const url = await serve({ report: async () => expect.unreachable() });
    const res = await post(url, { posting: "  " });
    expect(res.status).toBe(400);
  });

  test("returns the service's error status and body", async () => {
    const url = await serve({
      report: async () => {
        throw new ServiceError("Not one job posting.", 422, { fetched: { url: "u", text: "t", source: "page-text" } });
      },
    });
    const res = await post(url, { posting: "https://example.com/jobs" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Not one job posting.", fetched: { url: "u", text: "t", source: "page-text" } });
  });

  test("leaves other paths to the caller and 404s unknown gap paths", async () => {
    const url = await serve({ report: async () => RESPONSE });
    expect((await fetch(`${url}/api/other`)).status).toBe(418);
    expect((await fetch(`${url}/api/gap/report`)).status).toBe(404);
  });
});
