import { numbersIn } from "@career/core";
import { GapError } from "@career/gap-checker";
import { z } from "zod";
import type { Fact } from "./evidence.ts";

const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const experienceRule = z.strictObject({
  method: z.enum(["calendar", "estimates"]), asOf: date,
});
type Rule = z.infer<typeof experienceRule>;
type Input = Pick<Fact, "citation" | "value" | "kind" | "path"> & {
  context: { role: Pick<Fact["context"]["role"], "status" | "ids"> };
};

function invalid(): never {
  throw new GapError("Check the experience total, cited Role dates and supporting work for each period.", 409);
}

function month(value: unknown) {
  const parsed = date.safeParse(value);
  if (!parsed.success) invalid();
  return Number(parsed.data.slice(0, 4)) * 12 + Number(parsed.data.slice(5));
}

// Each Role is an explicit selection. Never infer time on a skill from a job's length.
export function calculateExperience(rule: Rule, text: string, facts: Input[]) {
  const cutoff = month(rule.asOf);
  const roles = new Map<string, Map<string, Fact["value"]>>();
  const work = new Map<string, string>();
  for (const f of facts) {
    if (f.kind === "role" && ["when.from", "when.to", "title"].includes(f.path)) {
      const fields = roles.get(f.citation.id) ?? new Map<string, Fact["value"]>();
      if (fields.has(f.path)) invalid();
      fields.set(f.path, f.value);
      roles.set(f.citation.id, fields);
    } else if (f.kind === "contribution" && f.path === "body" && typeof f.value === "string") {
      const role = f.context.role;
      const id = role.ids[0];
      if (!id || role.status !== "resolved" || role.ids.length !== 1 || work.has(id)) invalid();
      work.set(id, f.value);
    } else invalid();
  }
  if (!roles.size || [...work.keys()].some(id => !roles.has(id))) invalid();
  const spans = [...roles].map(([id, fields]) => {
    const start = month(fields.get("when.from"));
    const end = Math.min(month(fields.get("when.to")), cutoff);
    if (start > end || (!fields.has("title") && !work.has(id))) invalid();
    return { id, start, end, truncated: end < month(fields.get("when.to")) };
  }).sort((a, b) => a.start - b.start);

  let last = -Infinity, months = 0;
  const estimates: number[] = [];
  for (const { id, start, end, truncated } of spans) {
    if (rule.method === "estimates") {
      // Only sum explicit, non-overlapping estimates, one per Role.
      const durations = [...(work.get(id) ?? "").matchAll(/\babout (\d+|one|two|three|four|five|six|seven|eight|nine|ten) years?\b/gi)];
      if (start <= last || durations.length !== 1 || truncated) invalid();
      const years = Number(numbersIn(durations[0]![0])[0]);
      // A whole-year estimate may round up by half a year.
      if (!Number.isSafeInteger(years) || years < 1 || years * 12 > end - start + 1 + 6) invalid();
      estimates.push(years);
    }
    months += Math.max(0, end - Math.max(start, last + 1) + 1);
    last = Math.max(last, end);
  }
  if (rule.method === "estimates") {
    const years = estimates.reduce((a, b) => a + b, 0);
    const amounts = [...text.matchAll(/\babout (\d+) years?\b/gi)].map(m => Number(m[1]));
    if (!/^about \d+ years?\b/i.test(text) || amounts.shift() !== years || amounts.length !== estimates.length ||
        amounts.some((n, i) => n !== estimates[i])) invalid();
    return { method: rule.method, asOf: rule.asOf, estimates, years, stated: years };
  }
  const match = /^(?:I bring )?(?:(\d+)\+|over (\d+)) years\b/i.exec(text);
  const stated = Number(match?.[1] ?? match?.[2]);
  if (!Number.isSafeInteger(stated) || stated < 1 || months < stated * 12 + (match?.[2] ? 1 : 0)) invalid();
  return { method: rule.method, asOf: rule.asOf, months, years: Math.floor(months / 12), stated };
}
