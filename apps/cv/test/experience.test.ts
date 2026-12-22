import { expect, test } from "vitest";
import { calculateExperience } from "../src/v3/experience.ts";

function period(id: string, from: string, to: string, duration?: string) {
  const context = { role: { status: "resolved" as const, ids: [id] } };
  const fields = [["when.from", from], ["when.to", to], ["title", "Developer"]] as const;
  const facts: Parameters<typeof calculateExperience>[2] = fields.map(([path, value]) =>
    ({ citation: { id, path }, path, value, kind: "role", context }));
  if (duration) facts.push({ citation: { id: "CONTRIBUTION-" + id }, path: "body",
    value: duration, kind: "contribution", context });
  return facts;
}

test("calendar totals deduplicate overlaps and nested spans, skip gaps and stop at the reference month", () => {
  const facts = [...period("A", "2020-03", "2020-05"), ...period("B", "2020-01", "2020-08"),
    ...period("C", "2020-08", "2020-10"), ...period("D", "2021-01", "2021-12")];
  const rule = { method: "calendar", asOf: "2021-02" } as const;
  expect(calculateExperience(rule, "1+ years of work", facts).months).toBe(12);
  expect(() => calculateExperience(rule, "2+ years of work", facts)).toThrow();
  expect(() => calculateExperience(rule, "1+ years", facts.slice(1))).toThrow();
});

test("only explicit estimates from separate roles count, even for long jobs", () => {
  const rule = { method: "estimates", asOf: "2025-12" } as const;
  const text = "About 3 years total, about 2 years on tools and about 1 year on services";
  const first = period("A", "2017-01", "2019-12", "About two years on tools.");
  const second = period("B", "2020-01", "2025-12", "About 1 year on services.");
  expect(calculateExperience(rule, text, [...second, ...first]).years).toBe(3);
  expect(() => calculateExperience(rule, text.replace("3", "4"), [...first, ...second])).toThrow();
  expect(() => calculateExperience(rule, text, [...first, ...second.slice(0, -1)])).toThrow();
  expect(() => calculateExperience(rule, text, [...first, ...period("C", "2019-12", "2021-12", "About 1 year.")])).toThrow();
});
