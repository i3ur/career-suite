import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { modelLogEnabled, withModelLog, writeModelLog, type ModelCallLog } from "../src/call-log.ts";

const entry: ModelCallLog = { kind: "fit", mode: "local", model: "claude-opus-5-5", system: "S", prompt: "P", schema: {}, output: { ok: 1 }, ms: 5 };
const dir = () => mkdtempSync(join(tmpdir(), "model-log-"));

afterEach(() => vi.unstubAllEnvs());

describe("model call log", () => {
  test("is off by default", () => {
    expect(modelLogEnabled({})).toBe(false);
    expect(modelLogEnabled({ MODEL_LOG: "0" })).toBe(false);
    expect(modelLogEnabled({ MODEL_LOG: "1" })).toBe(true);
    const d = dir();
    expect(writeModelLog(entry, { env: { MODEL_LOG_DIR: d } })).toBeUndefined();
    expect(readdirSync(d)).toEqual([]);
  });

  test("writes the whole call as one JSON file when on", () => {
    const d = dir();
    const file = writeModelLog(entry, { env: { MODEL_LOG: "1", MODEL_LOG_DIR: d }, now: new Date("2026-12-03T10:00:00Z") })!;
    expect(file.startsWith(join(d, "2026-12-03T10-00-00-000Z-fit-claude-opus-5-5-"))).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ at: "2026-12-03T10:00:00.000Z", system: "S", prompt: "P", output: { ok: 1 } });
  });

  test("withModelLog logs results and errors, and passes both through", async () => {
    const d = dir();
    vi.stubEnv("MODEL_LOG", "1");
    vi.stubEnv("MODEL_LOG_DIR", d);
    const req = { kind: "cv-judge", mode: "remote" as const, model: "claude-opus-5-5", system: "S", prompt: "P", schema: {} };
    await expect(withModelLog(req, async () => ({ output: 1, raw: { text: "t" } }))).resolves.toEqual({ output: 1, raw: { text: "t" } });
    await expect(withModelLog(req, async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    const logs = readdirSync(d).map((f) => JSON.parse(readFileSync(join(d, f), "utf8")));
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => l.error ?? l.raw.text).sort()).toEqual(["boom", "t"]);
  });
});
