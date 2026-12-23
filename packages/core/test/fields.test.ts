import { describe, expect, it } from "vitest";
import { fieldList, fieldText } from "../src/index.ts";

describe("entity field helpers", () => {
  it("fieldText: the text, else empty", () => {
    expect(fieldText("a")).toBe("a");
    expect(fieldText(["a"])).toBe("");
    expect(fieldText(undefined)).toBe("");
    expect(fieldText(3)).toBe("");
  });

  it("fieldList: a list, one text as a list of one, an empty text as no items", () => {
    expect(fieldList(["a", "b"])).toEqual(["a", "b"]);
    expect(fieldList("a")).toEqual(["a"]);
    expect(fieldList("")).toEqual([]);
    expect(fieldList(undefined)).toEqual([]);
    expect(fieldList({ k: "v" })).toEqual([]);
  });
});
