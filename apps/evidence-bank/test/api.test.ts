import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { v3 } from "@career/core";
import { expect, test } from "vitest";
import { handleBankApi } from "../src/index.ts";
import type { BrowserData } from "../src/records.ts";

const SAMPLE = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank");
const ID = "CONTRIBUTION-RETRY-REVIEW";

async function withBank(run: (dir: string, call: (method: string, body?: unknown, path?: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  const dir = join(mkdtempSync(join(tmpdir(), "bank-api-")), "bank");
  cpSync(SAMPLE, dir, { recursive: true });
  const server = createServer((req, res) => {
    void handleBankApi(req, res, req.url!, { bankDir: () => dir }).then((handled) => {
      if (!handled) res.writeHead(418).end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(dir, async (method, body, path = "/api/bank/records") => {
      const res = await fetch(base + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    });
  } finally {
    server.close();
  }
}

test("lists every record with its fields, Sources and links", () => withBank(async (_dir, call) => {
  const { status, body } = await call("GET");
  expect(status).toBe(200);
  const { records } = body as BrowserData;
  expect(records).toHaveLength(14);
  const record = records.find((r) => r.id === ID)!;
  expect(record).toMatchObject({ kind: "contribution", group: "Claims" });
  expect(record.fields.find((f) => f.path === "body")!.sources).toEqual(["SOURCE-DISPATCH-INTERVIEW"]);
  expect(records.find((r) => r.id === "SOURCE-DISPATCH-INTERVIEW")!.incoming.map((l) => l.from)).toContain(ID);
  // The Claim endpoints of the earlier bank format are gone.
  expect((await call("GET", undefined, "/api/bank/claims")).status).toBe(404);
  expect((await call("GET", undefined, "/api/other")).status).toBe(418);
}));

test("a change is previewed, then applied only with its token, a confirmation and a current page", () => withBank(async (dir, call) => {
  const { records, revision } = (await call("GET")).body as BrowserData;
  const record = structuredClone(records.find((r) => r.id === ID)!.draft);
  record.body += " The audit lasted two days.";
  const before = v3.fingerprint(dir);
  const change = { revision, id: ID, record };
  const { token } = (await call("POST", change)).body;
  expect(token).toEqual(expect.any(String));
  expect((await call("POST", { ...change, token })).status).toBe(409);
  expect((await call("POST", { ...change, token: "other", confirmed: true })).status).toBe(409);
  expect(v3.fingerprint(dir)).toBe(before);

  expect((await call("POST", { ...change, token, confirmed: true })).status).toBe(200);
  expect(v3.readBankV3(dir).knowledge.get(ID).body).toContain("two days");
  // The page still shows the old revision: reload before the next edit.
  const next = { ...change, record: { ...record, body: "Another text." } };
  expect((await call("POST", next)).body.error).toContain("Reload");
}));

test("a bank of another format is an error, never a partial list", () => withBank(async (dir, call) => {
  writeFileSync(join(dir, "bank.md"), readFileSync(join(dir, "bank.md"), "utf8").replace("evidence-bank/3", "evidence-bank/2"));
  const { status, body } = await call("GET");
  expect([status, body.error]).toEqual([500, expect.stringContaining("format")]);
}));
