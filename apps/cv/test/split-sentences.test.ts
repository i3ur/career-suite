import { expect, test } from "vitest";
import { splitSentences } from "../src/v3/models.ts";

test("splits a Summary into sentences without cutting .NET or a number", () => {
  expect(splitSentences("Built .NET backends. Used ASP.NET Core and C#. Cut load time to 1.3 s."))
    .toEqual(["Built .NET backends.", "Used ASP.NET Core and C#.", "Cut load time to 1.3 s."]);
});
