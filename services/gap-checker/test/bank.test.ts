import { expect, test } from "vitest";
import { bankDir } from "../src/bank.ts";

test("bankDir: reject conflicting BANK_PATH, else the data folder's bank/", () => {
  expect(() => bankDir({ CAREER_DATA: "/a", BANK_PATH: "/b" })).toThrow(/Conflicting/);
  expect(bankDir({ CAREER_DATA: "/data" })).toBe("/data/bank");
});
