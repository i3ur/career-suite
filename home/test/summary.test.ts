import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TOOLS, type Tool } from "../src/products.ts";
import { isListening, ProcessManager, ToolError } from "../src/server/processes.ts";
import { bankSummary } from "../src/server/summary.ts";

const sampleBank = join(import.meta.dirname, "../../packages/core/test/fixtures/sample-bank-v2");

describe("bankSummary", () => {
  it("counts v3 context, Claims and Sources", () => {
    const dir = join(import.meta.dirname, "../../packages/core/test/fixtures/sample-bank-v3");
    expect(bankSummary(dir)).toMatchObject({ records: { Claims: 7, Context: 6, Sources: 1 } });
  });

  it("counts the sample bank", () => {
    const result = bankSummary(sampleBank);
    expect(result.ok).toBe(true);
    if (!result.ok || !("counts" in result)) throw new Error("Missing v2 counts");
    expect(result.counts).toEqual({ claim: 4, role: 1, project: 1, story: 1, question: 1 });
    expect(result.issues).toBe(0);
  });

  it("reports a missing folder instead of throwing", () => {
    const result = bankSummary(join(sampleBank, "nope"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("bank folder not found");
  });
});

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe("tool status", () => {
  it("sees a port that listens and one that doesn't", async () => {
    const server = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    expect(await isListening("127.0.0.1", port)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await isListening("127.0.0.1", port)).toBe(false);
  });

  it("checks every tool and finds the pid of one started elsewhere", async () => {
    const manager = new ProcessManager({
      runDir: join(tmpdir(), "no-such-run-dir"),
      probe: async (_host, port) => port === 4310,
      findPid: async () => 4242,
    });
    expect(await manager.statuses()).toEqual([
      { id: "gap-service", running: true, pid: 4242, managed: false },
      { id: "applications-tracker", running: false, managed: false },
      { id: "learn-library", running: false, managed: false },
    ]);
  });
});

describe("start and stop", () => {
  let runDir: string | undefined;
  afterEach(() => {
    if (runDir) rmSync(runDir, { recursive: true, force: true });
  });

  it("starts a tool in the background, logs it, and stops it", async () => {
    runDir = mkdtempSync(join(tmpdir(), "home-run-"));
    const port = await freePort();
    const script = `require("node:net").createServer().listen(${port}, "127.0.0.1", () => console.log("listening"))`;
    const tool = {
      ...TOOLS[0]!,
      host: "127.0.0.1",
      port,
      cwd: runDir,
      command: [process.execPath, "-e", script],
    } as unknown as Tool;
    const manager = new ProcessManager({ runDir, tools: [tool], findPid: async () => undefined });

    const started = await manager.start(tool.id);
    expect(started.managed).toBe(true);
    expect(existsSync(manager.pidPath(tool.id))).toBe(true);
    for (let i = 0; i < 50 && !(await isListening("127.0.0.1", port)); i++) await new Promise((r) => setTimeout(r, 100));
    expect((await manager.status(tool.id)).running).toBe(true);
    await expect(manager.start(tool.id)).rejects.toThrow(ToolError);

    const stopped = await manager.stop(tool.id);
    expect(stopped).toEqual({ id: tool.id, running: false, managed: false });
    expect(existsSync(manager.pidPath(tool.id))).toBe(false);
    expect(manager.log(tool.id)).toContain("started by the home screen");
    expect(manager.log(tool.id)).toContain("listening");
  });

  it("refuses a tool whose folder is missing", async () => {
    runDir = mkdtempSync(join(tmpdir(), "home-run-"));
    const tool = { ...TOOLS[0]!, port: await freePort(), cwd: join(runDir, "missing") } as Tool;
    const manager = new ProcessManager({ runDir, tools: [tool] });
    await expect(manager.start(tool.id)).rejects.toThrow("folder not found");
  });
});
