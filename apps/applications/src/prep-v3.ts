/**
 * The evidence part of an interview pack. It starts from the job's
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

export type TopicMatch = { topic: Topic; match: Match };

const MAX_MATCHES = 5;
/** Stories each requirement may start: the other facts stay under the requirement. */
const STORIES_PER_REQUIREMENT = 2;
/** A story is one answer, so it has room for few facts: at most this many, and two of each kind besides the first. */
const MAX_STORY_FACTS = 6;
const MAX_PER_KIND = 2;
const STORY_KINDS = ["problem", "objective", "responsibility", "decision", "contribution", "outcome"] as const;
/** What an answer needs most, after the fact it starts from. */
const STORY_NEEDS: readonly string[] = ["outcome", "problem", "decision", "objective", "contribution", "responsibility"];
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
 * The Claims that could tell one story with this one, nearest first: its direct
 * links, then what those build on and the results they led to. It stops there,
 * because one problem or goal can join a whole project.
 */
function linkedClaims(bank: v3.Snapshot, id: string): { near: string[]; far: string[] } {
  const inStory = (other: string) =>
    (STORY_KINDS as readonly string[]).includes(kindOf(bank, other)) && bank.knowledge.cite({ id: other }).validity !== "inactive";
  const to = (from: string) => bank.knowledge.linksFrom(from).map((link) => link.to).filter(inStory);
  const from = (target: string) => bank.knowledge.linksTo(target).map((link) => link.from).filter(inStory);
  const near = new Set([...to(id), ...from(id)]);
  near.delete(id);
  const far = new Set([...near].flatMap((other) => [...to(other), ...from(other).filter((x) => kindOf(bank, x) === "outcome")]));
  far.delete(id);
  return { near: [...near], far: [...far].filter((other) => !near.has(other)) };
}

const kindOf = (bank: v3.Snapshot, id: string): string => bank.knowledge.get(id).frontmatter.kind;

type Story = { members: string[]; more: number; seeAlso: Set<number> };

/** One answer around a fact: that fact and the linked ones it needs most. Facts another story tells are only pointed to. */
function storyOf(bank: v3.Snapshot, lead: string, told: Story[]): Story {
  const { near, far } = linkedClaims(bank, lead);
  const members = [lead];
  const seeAlso = new Set<number>();
  const perKind = new Map<string, number>();
  let more = 0;
  const byNeed = (ids: string[]) => [...ids].sort((a, b) => STORY_NEEDS.indexOf(kindOf(bank, a)) - STORY_NEEDS.indexOf(kindOf(bank, b)));
  for (const id of [...byNeed(near), ...byNeed(far)]) {
    const teller = told.findIndex((story) => story.members.includes(id));
    if (teller >= 0) {
      if (near.includes(id)) seeAlso.add(teller + 1);
      continue;
    }
    const kind = kindOf(bank, id);
    const count = perKind.get(kind) ?? 0;
    if (members.length >= MAX_STORY_FACTS || count >= MAX_PER_KIND) {
      more++;
      continue;
    }
    perKind.set(kind, count + 1);
    members.push(id);
  }
  return { members, more, seeAlso };
}

export type StoryCard = {
  requirements: string[];
  places: string[];
  lines: { label: string; text: string; notes: string }[];
  seeAlso: number[];
  more: number;
};

/** The stories a pack tells, before they are written as Markdown. */
export function storyCards(bank: v3.Snapshot, matches: TopicMatch[]): StoryCard[] {
  const told: Story[] = [];
  const cited = matches.map(({ topic, match }) => ({
    topic,
    // Unchecked matches past the first ones are too weak to start or join a story.
    ids: (match.status === "possible" ? match.units.slice(0, STORIES_PER_REQUIREMENT) : match.units)
      .map(({ id }) => id)
      .filter((id) => (STORY_KINDS as readonly string[]).includes(kindOf(bank, id))),
  }));
  for (const { ids } of cited) {
    for (const id of ids) {
      if (told.filter(({ members }) => ids.some((other) => members.includes(other))).length >= STORIES_PER_REQUIREMENT) break;
      if (!told.some(({ members }) => members.includes(id))) told.push(storyOf(bank, id, told));
    }
  }
  return told.map(({ members, more, seeAlso }) => ({
    requirements: [...new Set(cited.filter(({ ids }) => ids.some((id) => members.includes(id))).map(({ topic }) => flat(topic.text)))],
    places: [...new Set(members.map((id) => where(bank, id)).filter(Boolean))],
    lines: STORY_KINDS.flatMap((kind) => members
      .map((id) => ({ id, entity: bank.knowledge.get(id) }))
      .filter(({ entity }) => entity.frontmatter.kind === kind)
      .map(({ id, entity }) => ({
        label: STORY_LABELS[kind], text: flat(entity.body), notes: [whoDid(entity), doubt(bank, id)].filter(Boolean).join("; "),
      }))),
    seeAlso: [...seeAlso].sort((x, y) => x - y),
    more,
  }));
}

function renderStories(cards: StoryCard[]): string[] {
  const out: string[] = [];
  for (const [index, { requirements, places, lines, seeAlso, more }] of cards.entries()) {
    out.push(`### Story ${index + 1}`, "", `For: ${requirements.join(" / ")}`, "");
    if (places.length) out.push(places.join(" / "), "");
    for (const { label, text, notes } of lines) out.push(`- **${label}:** ${text}${notes ? ` (${notes})` : ""}`);
    if (seeAlso.length) out.push(`- See also: ${seeAlso.map((n) => `Story ${n}`).join(", ")}.`);
    if (more) out.push(`- ${more} more linked fact${more === 1 ? "" : "s"} in the bank not shown.`);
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
  /** The saved job's duties. The fit check does not rate them. */
  duties?: string[];
  fit?: JobFit;
}

/** Chooses the facts for each requirement, and sorts out which ones are open or partly covered. */
export function selectV3({ bank, topics, fit }: Pick<PackV3Input, "bank" | "topics" | "fit">) {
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
  const matches = topics.map((topic): TopicMatch => {
    const row = topic.ref ? rows.get(topic.ref) : undefined;
    return {
      topic,
      match: row?.verdict
        ? { status: row.verdict, units: (row.citations ?? []).map(cited), more: 0, reasoning: row.reasoning }
        : match(topic.text),
    };
  });
  const open = matches.filter(({ match: m }) => m.status === "gap" || m.status === "none");
  return {
    current,
    matches,
    must: open.filter(({ topic }) => !isNice(topic)),
    nice: open.filter(({ topic }) => isNice(topic)),
    partial: matches.filter(({ topic, match: m }) => m.status === "partial" && !isNice(topic)),
  };
}

export function renderPackV3({ head, bank, topics, source, duties = [], fit }: PackV3Input): string {
  const { current, matches, must, nice, partial } = selectV3({ bank, topics, fit });

  const basis = current
    ? `Facts come from the fit check of ${current.checked}.`
    : `${fit ? "The fit check is out of date" : "This job has no fit check for this bank"}, so facts were found by shared words. Check each one. Stories start from the ${STORIES_PER_REQUIREMENT} best matches of each requirement.`;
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

  if (duties.length) {
    lines.push("## Duties to expect questions about", "", "From the saved job. No facts were looked up for these, and the fit check does not rate them.", "",
      ...duties.map((duty) => `- ${flat(duty)}`), "");
  }

  const label = (topic: Topic) => `- ${topic.ref ? `${topic.ref} · ` : ""}${flat(topic.text)}`;
  const openLine = ({ topic, match: m }: TopicMatch) =>
    `${label(topic)} — ${m.status === "gap" ? "gap" : "no match found, please check"}`;
  lines.push("## Gaps", "", ...(must.length ? must.map(openLine) : ["- none"]), "");
  if (partial.length) {
    lines.push("Partly covered, prepare an honest answer:", "",
      ...partial.map(({ topic, match: m }) => `${label(topic)}${m.reasoning ? ` — ${flat(m.reasoning)}` : ""}`), "");
  }
  if (nice.length) lines.push("Nice-to-have, only talking points:", "", ...nice.map(openLine), "");

  const told = renderStories(storyCards(bank, matches));
  lines.push("## Interview-ready answers", "", ...(told.length ? told : ["- none", ""]));
  return lines.join("\n");
}
