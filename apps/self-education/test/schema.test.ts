import { describe, expect, it } from "vitest";
import { ItemSchema } from "../src/core/schema.ts";

const minimal = { id: "clean-code", type: "book", title: "Clean Code", added: "2026-01-02" };

describe("ItemSchema", () => {
  it("parses a minimal item and fills defaults", () => {
    expect(ItemSchema.parse(minimal)).toEqual({
      ...minimal,
      author: null,
      url: null,
      file: null,
      status: "on-shelf",
      priority: "someday",
      tags: [],
      goal: null,
      started: null,
      finished: null,
      summary: null,
      related: [],
    });
  });

  it.each(["Clean-Code", "clean_code", "clean--code", "-clean", "clean-", "clean code", ""])("rejects id %j", (id) => {
    expect(ItemSchema.safeParse({ ...minimal, id }).success).toBe(false);
  });

  it("rejects unknown status and priority", () => {
    expect(ItemSchema.safeParse({ ...minimal, status: "reading" }).success).toBe(false);
    expect(ItemSchema.safeParse({ ...minimal, priority: "urgent" }).success).toBe(false);
  });

  it("rejects unknown type", () => {
    expect(ItemSchema.safeParse({ ...minimal, type: "article" }).success).toBe(false);
  });

  it.each(["2026-1-2", "02.01.2026", "2026/01/02", "2026-01-02T10:00:00Z"])("rejects date %j", (d) => {
    expect(ItemSchema.safeParse({ ...minimal, added: d }).success).toBe(false);
    expect(ItemSchema.safeParse({ ...minimal, finished: d }).success).toBe(false);
  });
});
