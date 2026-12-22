/**
 * The Bank v3 part of an interview pack. It starts from the job's
 * requirements: a current fit check names the facts for each one, otherwise
 * facts that share words with it are shown as possible matches. No model call.
 */
import { v3, type FitVerdict, type JobFit } from "@career/core";

export type Topic = {
  /** The heading it stands under: Must-have, Nice-to-have, or the JD's own. */
  section: string;
  text: string;
  /** The saved job's requirement id; missing when the JD text is quoted. */
  ref?: string;
};

type Entity = v3.Snapshot["entities"][number];
type Unit = { id: string; path?: string; text: string; search: string };
type Match = { status: FitVerdict | "possible" | "none"; units: Unit[]; more: number; missing?: string[]; reasoning?: string };

const MAX_MATCHES = 5;
/** Unchecked matches that start a story, per requirement: the rest wait until someone checks them. */
const STORY_MATCHES = 2;
const STORY_KINDS = ["problem", "objective", "responsibility", "decision", "contribution", "outcome"] as const;
const STORY_LABELS: Record<(typeof STORY_KINDS)[number], string> = {
  problem: "Problem", objective: "Goal", responsibility: "Responsibility",
  decision: "Decision", contribution: "Work", outcome: "Result",
};
/** Job-advert words that say nothing about the subject of a requirement. */
const GENERIC = new Set(
  ("ability able about across advanced after also background both commercial deep degree demonstrated each ensure etc excellent " +
    "experience experienced expertise familiar familiarity from good great hands have having ideally including into knowledge " +
    "least like minimum modern more most must nice other over plus practical preferably preferred professional proficiency " +
    "proficient proven required requirement requirements role several similar skill skills solid some strong such than that " +
    "their them these they this through tools understanding using various well what when where which while will willing " +
    "willingness with within work worked working year years your").split(" "),
);

const flat = (text: string) => text.replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();
const wordsOf = (text: string) => text.match(/[\p{L}\p{N}+#]+/gu) ?? [];
/** "systems" and "system" are one word here. Capitals are kept: they tell an acronym from a common word. */
const stem = (word: string) => word.toLowerCase().replace(/(?<=\p{L}{3})(?<!s)s$/u, "");
const isAcronym = (word: string) => word.length < 4 && /\p{L}/u.test(word) && word === word.toUpperCase();

/** The words of a requirement worth looking for, each with its spelling there. Short words count only as acronyms (AWS, NET) or with a sign (C#). */
function searchWords(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const word of wordsOf(text)) {
    if (/[+#]/.test(word) && /\p{L}/u.test(word)) out.set(word.toLowerCase(), word);
    else if (word.length > 1 && isAcronym(word)) out.set(word, word);
    else if (word.length >= 4 && !/^\d+$/.test(word) && !GENERIC.has(word.toLowerCase())) out.set(stem(word), word);
  }
  return out;
}

const factText = (path: string, value: string | string[]) => {
  const text = flat([value].flat().join(", "));
  return path === "body" ? text : `${path.split(".").at(-1)}: ${text}`;
};

/** What a requirement can match: one unit per record, and one per entry of the person (a language, a course). */
function units(bank: v3.Snapshot): Map<string, Unit> {
  const out = new Map<string, Unit>();
  for (const { citation, kind, path, value } of v3.usableFacts(bank)) {
    if (path.startsWith("attribution.")) continue;
    const entry = kind === "person" ? path.split(".").slice(0, 2).join(".") : undefined;
    const key = entry ? `${citation.id}.${entry}` : citation.id;
    const text = factText(path, value);
    const words = [value].flat().join(" ");
    const unit = out.get(key);
    if (unit) {
      unit.text += `; ${text}`;
      unit.search += ` ${words}`;
    } else out.set(key, { id: citation.id, ...(entry && { path: entry }), text, search: words });
  }
  // A Claim about a skill or product need not repeat its name.
  for (const unit of out.values()) {
    for (const { field, to } of bank.knowledge.linksFrom(unit.id)) {
      const f = bank.knowledge.get(to).frontmatter;
      if (field.includes(".") || !["skill", "product", "project"].includes(f.kind)) continue;
      unit.search += ` ${"name" in f ? f.name ?? "" : ""} ${f.kind === "skill" ? (f.aliases ?? []).join(" ") : ""}`;
    }
  }
  return out;
}

function matcher(all: Unit[]) {
  const indexed = all.map((unit) => {
    const words = wordsOf(unit.search);
    // Exact forms serve acronyms and C#; stems serve ordinary words.
    return { unit, words: new Set([...words.filter(isAcronym), ...words.map((w) => w.toLowerCase()), ...words.map(stem)]) };
  });
  return (requirement: string): Match => {
    const missing: string[] = [];
    const weights = [...searchWords(requirement)].map(([word, spelling]) => {
      const count = indexed.filter((entry) => entry.words.has(word)).length;
      if (!count) missing.push(spelling);
      // A rare word says more than one that half the bank uses.
      return [word, Math.log(1 + indexed.length / Math.max(count, 1))] as const;
    });
    const scored = indexed
      .map(({ unit, words }) => ({ unit, score: weights.reduce((sum, [word, weight]) => sum + (words.has(word) ? weight : 0), 0) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || (a.unit.id < b.unit.id ? -1 : 1));
    const best = scored.filter(({ score }) => score >= scored[0]!.score / 2).slice(0, MAX_MATCHES);
    return {
      status: scored.length ? "possible" : "none",
      units: best.map(({ unit }) => unit),
      more: scored.length - best.length,
      missing,
    };
  };
}

const list = (value: string | readonly string[]) => [value].flat().join(", ");

/** Who did it, so that the person never takes credit for a customer's or a team's work. */
function whoDid({ frontmatter: f }: Entity): string {
  if (!("attribution" in f)) return "";
  const { actor, involvement } = f.attribution;
  return `done by: ${actor === "self" ? "me" : actor}; my part: ${list(involvement)}`;
}

function where(bank: v3.Snapshot, id: string): string {
  const { role } = bank.knowledge.context(id);
  if (role.status === "ambiguous") return "role not clear";
  return role.ids.map((roleId) => {
    const { when } = bank.knowledge.cite({ id: roleId });
    const field = (path: string) => String(bank.knowledge.cite({ id: roleId, path }).value);
    const dates = typeof when === "object" ? [when.from, when.to].filter(Boolean).join(" to ") : when;
    return `${field("title")} at ${field("employer")}, ${dates}`;
  }).join(" / ");
}

const doubt = (bank: v3.Snapshot, id: string) =>
  bank.knowledge.cite({ id }).validity === "uncertain" ? "may be out of date" : "";

function factLine(bank: v3.Snapshot, unit: Unit): string {
  const notes = [whoDid(bank.knowledge.get(unit.id)), unit.path ? "" : where(bank, unit.id), doubt(bank, unit.id)].filter(Boolean);
  return `- \`${unit.id}\`${unit.path ? ` (${unit.path})` : ""} — ${unit.text}${notes.length ? ` — ${notes.join("; ")}` : ""}`;
}

/**
 * The Claims that tell one story with this one: its direct links, then what
 * those build on and the results they led to. It stops there, because one
 * problem or goal can join a whole project.
 */
function storyOf(bank: v3.Snapshot, id: string): string[] {
  const inStory = (other: string) =>
    (STORY_KINDS as readonly string[]).includes(bank.knowledge.get(other).frontmatter.kind) &&
    bank.knowledge.cite({ id: other }).validity !== "inactive";
  const to = (from: string) => bank.knowledge.linksFrom(from).map((link) => link.to).filter(inStory);
  const from = (target: string) => bank.knowledge.linksTo(target).map((link) => link.from).filter(inStory);
  const near = [...to(id), ...from(id)];
  const results = near.flatMap(from).filter((other) => bank.knowledge.get(other).frontmatter.kind === "outcome");
  return [...new Set([id, ...near, ...near.flatMap(to), ...results])];
}

function stories(bank: v3.Snapshot, matches: { topic: Topic; match: Match }[]): string[] {
  const reasons = new Map<string, Set<string>>();
  for (const { topic, match } of matches) {
    for (const { id } of match.status === "possible" ? match.units.slice(0, STORY_MATCHES) : match.units) {
      if (!(STORY_KINDS as readonly string[]).includes(bank.knowledge.get(id).frontmatter.kind)) continue;
      if (!reasons.has(id)) reasons.set(id, new Set());
      reasons.get(id)!.add(topic.text);
    }
  }
  // Work on the same problem or goal is one story, told once.
  const told: Set<string>[] = [];
  for (const lead of reasons.keys()) {
    if (told.some((story) => story.has(lead))) continue;
    const members = storyOf(bank, lead);
    const same = told.find((story) => members.some((id) => story.has(id)));
    if (same) for (const id of members) same.add(id);
    else told.push(new Set(members));
  }
  const out: string[] = [];
  for (const [index, story] of told.entries()) {
    const members = [...story];
    const requirements = new Set(members.flatMap((id) => [...(reasons.get(id) ?? [])]));
    out.push(`### Story ${index + 1}`, "", `For: ${[...requirements].map(flat).join(" / ")}`, "");
    const places = [...new Set(members.map((id) => where(bank, id)).filter(Boolean))];
    if (places.length) out.push(places.join(" / "), "");
    for (const kind of STORY_KINDS) {
      for (const id of members) {
        const entity = bank.knowledge.get(id);
        if (entity.frontmatter.kind !== kind) continue;
        const notes = [whoDid(entity), doubt(bank, id)].filter(Boolean).join("; ");
        out.push(`- **${STORY_LABELS[kind]}:** ${flat(entity.body)}${notes ? ` (${notes})` : ""}`);
      }
    }
    out.push("");
  }
  return out;
}

const isNice = (topic: Topic) => ["nice-to-have", "preferred"].includes(topic.section.toLowerCase());

const STATUS: Record<Match["status"], string> = {
  strong: "- [x] Strong, from the fit check.",
  partial: "- [x] Partial, from the fit check.",
  gap: "- [x] Gap, from the fit check.",
  possible: "- [ ] Possible match, please check. These facts only share words with the requirement.",
  none: "- [ ] No match found. The bank may still have a fact in other words.",
};

export interface PackV3Input {
  /** The pack's title and tracker lines. */
  head: string[];
  bank: v3.Snapshot;
  topics: Topic[];
  /** Where the topics come from. */
  source: string;
  fit?: JobFit;
}

export function renderPackV3({ head, bank, topics, source, fit }: PackV3Input): string {
  const current = fit && !fit.stale ? fit : undefined;
  const rows = new Map(current?.rows.map((row) => [row.ref, row]));
  const all = units(bank);
  const match = matcher([...all.values()]);

  const cited = ({ id, path }: v3.Citation): Unit => {
    const whole = all.get(id);
    if (!path && whole) return whole;
    const { value } = bank.knowledge.cite({ id, path: path ?? "body" });
    return { id, ...(path && { path }), text: factText(path ?? "body", value as string | string[]), search: "" };
  };
  const matches = topics.map((topic) => {
    const row = topic.ref ? rows.get(topic.ref) : undefined;
    return {
      topic,
      match: row?.verdict
        ? { status: row.verdict, units: (row.citations ?? []).map(cited), more: 0, reasoning: row.reasoning }
        : match(topic.text),
    } satisfies { topic: Topic; match: Match };
  });

  const basis = current
    ? `Facts come from the fit check of ${current.checked}.`
    : `${fit ? "The fit check is out of date" : "This job has no fit check for this bank"}, so facts were found by shared words. Check each one. Stories start from the ${STORY_MATCHES} best matches of each requirement.`;
  const lines = [...head, "## Private preparation", "", "Bank ids are for you. Do not say or send them. Check who did what before you speak.", "",
    "## Requirements and facts", "", source, ""];
  if (topics.length) lines.push(basis, "");
  else lines.push("No requirements to prepare from, so no facts were chosen. Save the job and make its list (`job-reqs`), then run `init --new-version`.", "");

  for (const { topic, match: m } of matches) {
    lines.push(`### ${topic.section}${topic.ref ? ` ${topic.ref}` : ""} · ${flat(topic.text)}`, "", STATUS[m.status]);
    if (m.reasoning) lines.push(`- Why: ${flat(m.reasoning)}`);
    if (m.status === "possible" && m.missing?.length) lines.push(`- Words not found in the bank: ${m.missing.join(", ")}. Part of this may be a gap.`);
    lines.push(...m.units.map((unit) => factLine(bank, unit)));
    if (m.more) lines.push(`- ${m.more} weaker match${m.more === 1 ? "" : "es"} not shown.`);
    lines.push("");
  }

  const open = matches.filter(({ match: m }) => m.status === "gap" || m.status === "none");
  const openLine = ({ topic, match: m }: (typeof matches)[number]) =>
    `- ${topic.ref ? `${topic.ref} · ` : ""}${flat(topic.text)} — ${m.status === "gap" ? "gap" : "no match found, please check"}`;
  const must = open.filter(({ topic }) => !isNice(topic));
  const nice = open.filter(({ topic }) => isNice(topic));
  lines.push("## Gaps", "", ...(must.length ? must.map(openLine) : ["- none"]), "");
  if (nice.length) lines.push("Nice-to-have, only talking points:", "", ...nice.map(openLine), "");

  const told = stories(bank, matches);
  lines.push("## Interview-ready answers", "", ...(told.length ? told : ["- none", ""]));
  return lines.join("\n");
}
