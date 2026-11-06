import { join } from "node:path";
import { expect, it } from "vitest";
import { describeBank } from "../src/index.ts";

it("reads the bank through the core package", () => {
  const sample = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank");
  expect(describeBank(sample)).toBe("10 records, 2 notes");
});
