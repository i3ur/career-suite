import { join } from "node:path";
import { expect, it } from "vitest";
import { describeBank } from "../src/index.ts";

it("reads the Bank v2 sample through the core package", () => {
  const sample = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2");
  expect(describeBank(sample)).toBe("10 entities, 2 notes");
});
