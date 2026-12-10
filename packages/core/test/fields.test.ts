import { describe, expect, it } from "vitest";
import { fieldList, fieldListKeepEmpty, fieldString, fieldText } from "../src/index.ts";

describe("entity field helpers", () => {
  it("fieldText: the text, else empty", () => {
    expect(fieldText("a")).toBe("a");
    expect(fieldText(["a"])).toBe("");
    expect(fieldText(undefined)).toBe("");
    expect(fieldText(3)).toBe("");
  });

  it("fieldString: the text, else undefined", () => {
    expect(fieldString("a")).toBe("a");
    expect(fieldString("")).toBe("");
    expect(fieldString(["a"])).toBeUndefined();
    expect(fieldString(undefined)).toBeUndefined();
  });

  it("fieldList: a list, one text as a list of one, an empty text as no items", () => {
    expect(fieldList(["a", "b"])).toEqual(["a", "b"]);
    expect(fieldList("a")).toEqual(["a"]);
    expect(fieldList("")).toEqual([]);
    expect(fieldList(undefined)).toEqual([]);
    expect(fieldList({ k: "v" })).toEqual([]);
  });

  it("fieldListKeepEmpty: like fieldList, but an empty text stays one empty item", () => {
    expect(fieldListKeepEmpty(["a"])).toEqual(["a"]);
    expect(fieldListKeepEmpty("a")).toEqual(["a"]);
    expect(fieldListKeepEmpty("")).toEqual([""]);
    expect(fieldListKeepEmpty(undefined)).toEqual([]);
  });
});
