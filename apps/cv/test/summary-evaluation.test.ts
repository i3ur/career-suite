import { expect, test, vi } from "vitest";
import * as gap from "@career/gap-checker";
import { evaluateSummary } from "../src/summary-evaluation.ts";

test("the independent reader sees only the posting and plain summary, one version per call", async () => {
  const output = {
    takeaway: "Builds internal tools", strongestEvidence: "Automated checks", distinctiveDetail: "none",
    distraction: "none", keepReading: true, reason: "Directly relevant",
  };
  const call = vi.spyOn(gap, "generateStructured").mockResolvedValue({ output, mode: "local", usage: {} });
  try {
    for (const summary of ["First text", "Other text"]) {
      expect(await evaluateSummary("Tooling role", summary, { model: "gpt-6.2-sol", effort: "low" })).toEqual(output);
      const request = call.mock.lastCall![0];
      expect(request.model).toBe("gpt-6.2-sol");
      expect(request.effort).toBe("low");
      expect(JSON.parse(request.prompt)).toEqual({ posting: "Tooling role", summary });
      expect(request.schema.parse(output)).toEqual(output);
    }
    expect(call).toHaveBeenCalledTimes(2);
  } finally {
    call.mockRestore();
  }
});
