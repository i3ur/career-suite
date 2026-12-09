import { describe, expect, it, vi } from "vitest";
import {
  checkHealth, defaultSelection, findItems, inboxText, isSavableUrl, mapResult,
  normalizeServer, parseTags, saveTab, savableTabs,
} from "../extension/api.js";

const res = (status: number, body: unknown) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

describe("extension helpers", () => {
  it("parses tags to lowercase kebab, deduped", () => {
    expect(parseTags("AI Agents, unity,, ai agents ,")).toEqual(["ai-agents", "unity"]);
    expect(parseTags("")).toEqual([]);
    expect(parseTags(undefined)).toEqual([]);
  });

  it("normalizes the server URL", () => {
    expect(normalizeServer("")).toBe("http://127.0.0.1:7878");
    expect(normalizeServer(" http://localhost:9000/// ")).toBe("http://localhost:9000");
  });

  it("only http(s) urls are savable", () => {
    expect(isSavableUrl("https://a.com/x")).toBe(true);
    for (const u of ["chrome://extensions", "about:blank", "file:///a.pdf", "chrome-extension://x/y.html", "", undefined])
      expect(isSavableUrl(u)).toBe(false);
  });

  it("filters tabs and picks the default selection", () => {
    const tabs = [
      { url: "https://a.com", title: "A" },
      { url: "https://a.com", title: "A again" },
      { url: "chrome://settings", title: "S" },
      { url: "https://b.com", title: "B" },
    ];
    expect(savableTabs(tabs).map((t) => t.url)).toEqual(["https://a.com", "https://b.com"]);
    expect(defaultSelection(tabs, new Set(["https://a.com"]))).toEqual(["https://b.com"]);
  });

  it("builds inbox text", () => {
    expect(inboxText(["https://a.com", "https://b.com"])).toBe("https://a.com\nhttps://b.com\n");
    expect(inboxText([])).toBe("");
  });

  it("maps responses", () => {
    expect(mapResult(201, { meta: { id: "foo" } })).toEqual({ kind: "saved", id: "foo" });
    expect(mapResult(409, { error: "dup", id: "bar" })).toMatchObject({ kind: "exists", id: "bar" });
    expect(mapResult(400, { error: "nope" })).toEqual({ kind: "error", message: "nope" });
    expect(mapResult(500, null)).toEqual({ kind: "error", message: "HTTP 500" });
  });
});

describe("extension api calls", () => {
  it("checkHealth", async () => {
    expect(await checkHealth("http://s", vi.fn().mockResolvedValue(res(200, { ok: true })))).toBe(true);
    expect(await checkHealth("http://s", vi.fn().mockResolvedValue(res(500, {})))).toBe(false);
    expect(await checkHealth("http://s", vi.fn().mockRejectedValue(new Error("down")))).toBe(false);
  });

  it("findItems encodes the url and tolerates failure", async () => {
    const f = vi.fn().mockResolvedValue(res(200, [{ meta: { id: "x" } }]));
    expect(await findItems("http://s", "https://a.com/?q=1&r=2", f)).toHaveLength(1);
    expect(f).toHaveBeenCalledWith("http://s/api/items?url=https%3A%2F%2Fa.com%2F%3Fq%3D1%26r%3D2");
    expect(await findItems("http://s", "u", vi.fn().mockRejectedValue(new Error("x")))).toEqual([]);
  });

  it("saveTab posts the contract body", async () => {
    const f = vi.fn().mockResolvedValue(res(201, { meta: { id: "new-id" } }));
    const r = await saveTab("http://s", { url: "https://a.com", title: "A" }, { priority: "next", tags: ["t"] }, f);
    expect(r).toEqual({ kind: "saved", id: "new-id" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://s/api/items");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ source: "https://a.com", title: "A", priority: "next", tags: ["t"] });
  });

  it("saveTab maps 409 and network errors", async () => {
    const dup = vi.fn().mockResolvedValue(res(409, { error: "dup", id: "old" }));
    expect(await saveTab("http://s", { url: "u" }, {}, dup)).toMatchObject({ kind: "exists", id: "old" });
    const down = vi.fn().mockRejectedValue(new Error("Failed to fetch"));
    expect(await saveTab("http://s", { url: "u" }, {}, down)).toEqual({ kind: "error", message: "Failed to fetch" });
  });
});
