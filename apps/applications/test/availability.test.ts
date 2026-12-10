import { describe, expect, it } from "vitest";
import { checkUrl, classify } from "../src/availability.ts";

describe("job availability", () => {
  it("classifies by status, closed markers and redirects", () => {
    expect(classify(404, "https://x.example/j/1", "")).toBe("closed");
    expect(classify(410, "https://x.example/j/1", "")).toBe("closed");
    expect(classify(403, "https://x.example/j/1", "")).toBe("unknown");
    expect(classify(undefined, "https://x.example/j/1", "")).toBe("unknown");
    expect(classify(200, "https://x.example/j/1", `<html>${"x".repeat(50)}This job is no longer available</html>`)).toBe("closed");
    expect(classify(200, "https://job-boards.greenhouse.io/acme?error=true", "x")).toBe("closed");
    expect(classify(200, "https://x.example/careers/", "y".repeat(3000), "https://x.example/careers/job/1")).toBe("closed");
    expect(classify(200, "https://x.example/j/1", "a".repeat(3000), "https://x.example/j/1")).toBe("open");
    expect(classify(200, "https://x.example/j/1", "<div id=app></div>", "https://x.example/j/1")).toBe("unknown");
  });

  it("asks the Greenhouse API for Greenhouse postings, and treats network errors as unknown", async () => {
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    expect(await checkUrl("https://boards.greenhouse.io/acme/jobs/123", fake)).toBe("closed");
    expect(asked).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs/123"]);
    const failing = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await checkUrl("https://x.example/j/1", failing)).toBe("unknown");
  });
});
