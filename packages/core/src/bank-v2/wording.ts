/**
 * Mechanical checks of a wording against its Claim's statement. They catch
 * the two things code can check reliably: a number the statement doesn't
 * hold, and a verb stronger than any verb in the statement. "No new facts"
 * beyond that stays with CV review.
 */

/** Numbers in a text, normalized: "1,300" → "1300", "1.3" stays, "80k" → "80". */
export function numbersIn(text: string): string[] {
  // A number glued to a letter is a name, not a quantity (3D, 2D, ES2015), except k/m/b multipliers (80k, 1.3m).
  const found = text.match(/(?<![A-Za-z])\d+(?:[.,]\d+)*(?![A-Za-jln-z]|[A-Z])/g) ?? [];
  return found.map((raw) => (/^\d{1,3}(,\d{3})+$/.test(raw) ? raw.replace(/,/g, "") : raw.replace(",", ".")));
}

/**
 * Verb strength, lowest first. Forms that are also common nouns (build, designs, lead) are left out. A wording may not use a verb above the
 * strongest verb in its statement. Matched as whole words, case-insensitive.
 */
export const VERB_LADDER: readonly (readonly string[])[] = [
  ["helped", "help", "helps", "helping", "assisted", "assist", "supported", "support", "participated", "participate", "contributed", "contribute", "contributes", "contributing", "collaborated", "used", "uses", "worked", "works"],
  ["built", "implemented", "implements", "developed", "develops", "created", "creates", "delivered", "delivers", "designed", "wrote", "writes", "shipped", "ships", "integrated", "integrates", "migrated", "optimized", "optimised", "automated", "introduced", "established"],
  ["led", "leads", "leading", "drove", "drives", "driving", "driven", "owned", "owns", "managed", "manages", "headed", "directed", "spearheaded", "architected", "championed"],
];

export const VERB_LEVEL_NAMES = ["contributed", "built", "led"] as const;

/** The strongest verb level a text uses, or -1 when it uses none from the ladder. */
export function verbLevel(text: string): { level: number; verb?: string } {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  let best: { level: number; verb?: string } = { level: -1 };
  words.forEach((word, i) => {
    // "helped build", "contributed to leading": the helper sets the level, not the verb after it.
    const helped = words.slice(Math.max(0, i - 2), i).some((before) => HELPERS.includes(before));
    VERB_LADDER.forEach((verbs, level) => {
      const effective = helped ? 0 : level;
      if (effective > best.level && verbs.includes(word)) best = { level: effective, verb: word };
    });
  });
  return best;
}

/** Verbs that lower the verb right after them to the lowest rung. */
const HELPERS = ["helped", "help", "helps", "helping", "assisted", "contributed", "contributing", "supported"];

export interface WordingProblem {
  code: "wording-number" | "wording-verb";
  message: string;
}

/** Problems of one wording against its statement. */
export function checkWording(statement: string, wording: string): WordingProblem[] {
  const problems: WordingProblem[] = [];
  const known = new Set(numbersIn(statement));
  const extra = [...new Set(numbersIn(wording).filter((n) => !known.has(n)))];
  if (extra.length > 0) {
    problems.push({ code: "wording-number", message: `number ${extra.join(", ")} is not in the statement` });
  }
  const said = verbLevel(statement);
  const printed = verbLevel(wording);
  // The lowest rung (helped, used, contributed) is always allowed.
  if (printed.level > Math.max(said.level, 0)) {
    const ceiling = said.level < 0 ? "no ladder verb" : `"${said.verb}"`;
    problems.push({ code: "wording-verb", message: `verb "${printed.verb}" is stronger than the statement's ${ceiling}` });
  }
  return problems;
}
