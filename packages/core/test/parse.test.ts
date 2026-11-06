import { describe, expect, it } from "vitest";
import { commaTokens, parseRecords, splitLines } from "../src/index.ts";

describe("splitLines", () => {
  it("splits like Python's str.splitlines()", () => {
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\n")).toEqual(["a"]);
    expect(splitLines("a\r\nb\rc d\n\ne")).toEqual(["a", "b", "c", "d", "", "e"]);
  });
});

describe("parseRecords", () => {
  it("only takes known kinds and ids without spaces", () => {
    const text = "## Claim: CLM-A-01\n- **x:** 1\n## Note: N-1\n- **y:** 2\n## Claim: two words\n- **z:** 3\n";
    const [record, ...rest] = parseRecords(text, "f.md");
    expect(rest).toEqual([]);
    // Unknown headings do not end a record, as in validate_bank.py.
    expect(record!.fields).toEqual({ x: ["1"], y: ["2"], z: ["3"] });
  });

  it("ignores field-like lines with upper-case names", () => {
    const [record] = parseRecords("## Role: ROLE-A-2020\n- **Employer:** A\n- **employer:**   A  \n", "f.md");
    expect(record!.fields).toEqual({ employer: ["A"] });
    expect(record!.body).toBe("- **Employer:** A");
  });

  it("splits comma tokens across repeated values", () => {
    const [record] = parseRecords("## Claim: CLM-A-01\n- **links:** A, B,\n- **links:** C\n", "f.md");
    expect(commaTokens(record!, "links")).toEqual(["A", "B", "C"]);
  });
});
