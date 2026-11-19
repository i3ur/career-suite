import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Agent skills live in packages/core/skills/<name>/. A skill's rules.md holds
 * the model prompt (or rules) for its step, so the step can be tuned without
 * touching code. Each `## Heading` starts a section; code reads a section's
 * text word for word, with blank lines at its start and end removed. Text
 * before the first heading is for people and is never sent.
 */

export function skillsDir(): string {
  return fileURLToPath(new URL("../skills/", import.meta.url));
}

export function skillRulesPath(skill: string): string {
  return `${skillsDir()}${skill}/rules.md`;
}

/** The `##` sections of a rules.md text, by heading. */
export function parseRules(text: string): Map<string, string> {
  const sections = new Map<string, string>();
  const parts = text.replace(/\r\n/g, "\n").split(/^## (.+)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i]!.trim();
    if (sections.has(heading)) throw new Error(`rules.md: section "${heading}" appears twice`);
    sections.set(heading, parts[i + 1]!.replace(/^\n+/, "").replace(/\s+$/, ""));
  }
  return sections;
}

/** Reads a skill's rules.md and returns the named sections, failing on a missing or empty one. */
export function readSkillRules<const K extends string>(skill: string, headings: readonly K[]): Record<K, string> {
  const path = skillRulesPath(skill);
  const sections = parseRules(readFileSync(path, "utf8"));
  const out = {} as Record<K, string>;
  for (const heading of headings) {
    const text = sections.get(heading);
    if (!text) throw new Error(`${path}: no "## ${heading}" section`);
    out[heading] = text;
  }
  return out;
}
