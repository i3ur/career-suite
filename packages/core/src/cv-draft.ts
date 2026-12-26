import { resolveDataRoot } from "./data-root.ts";
import { dataFolder } from "./data-folder.ts";

/**
 * A CV draft: its lines, what each line cites, and its Markdown form. The CV
 * app drafts, checks and saves them (apps/cv/src/v3). Every line keeps the
 * evidence it cites, as `RECORD-ID` or `RECORD-ID.field.path`.
 *
 * In Markdown each line ends with the ids it cites in an HTML comment,
 * `text <!-- ROLE-X.title CONTRIBUTION-Y -->`. An optional `## Projects`
 * section after the experience holds personal projects: `### name`, its
 * dates, its lines.
 */

export type DraftLine = {
  text: string;
  /** What the line cites; a role heading in Markdown also lists its Role id first. */
  claims: string[];
};

export type DraftRole = {
  role: string;
  /** `<employer> — <title>`, from the Role. */
  heading: string;
  /** `June 2024–Present`, from the Role. */
  dates: string;
  /** The Role's title, dates and location Claims, which back the heading. */
  claims: string[];
  bullets: DraftLine[];
};

/**
 * A personal project (the Projects section): lines citing Claims that belong
 * to no Role, under a name and optional dates in the user's words. The review
 * checks the name and dates against the Claims its lines cite.
 */
export type DraftProject = {
  name: string;
  /** "2025–Present", or "". */
  dates: string;
  claims?: string[];
  bullets: DraftLine[];
};

export type CvDraft = {
  id: string;
  /** The saved job of a job CV; "" for a generic CV. */
  job: string;
  /** The saved setup of a generic CV (roadmap 1.7); "" for a job CV. */
  setup: string;
  /** Date of the fit check it was drafted from; "" for a generic CV. */
  fit: string;
  /**
   * Evidence the user added to this draft on purpose, beyond its fit or setup
   * (backed by a current Wording or context field when added). It stays allowed whatever a new fit picks.
   */
  added?: string[];
  /**
   * "agent": the agent picked this draft's lines from the whole bank (the
   * cv-draft skill, from a `--skeleton` draft), so it may cite any
   * fact, not only its fit's. Unset: code placed the fit's evidence.
   */
  selection?: "agent";
  /**
   * The oldest Roles (a run at the end of `roles`, none with bullets), printed
   * as one "Earlier roles" line of titles, employers and years instead of a
   * heading each. Chosen per draft; the Roles stay in `roles` and are checked.
   */
  condensed?: string[];
  /**
   * The line under your name ("Staff Unity Engineer") and the one under it
   * ("Unity/C# · Performance · …"): how you position yourself, not a fact, so
   * they cite no Claim. Kept in the front matter; only the export prints them.
   */
  headline: string;
  descriptor: string;
  headlineCitations?: string[];
  descriptorCitations?: string[];
  /** Prints the relocation line (the job needs a move). */
  relocation: boolean;
  revision: number;
  created: string;
  edited: string;
  /** Name first, then location, citizenship, relocation and contact lines. */
  header: DraftLine[];
  summary: DraftLine[];
  skills: DraftLine[];
  roles: DraftRole[];
  /** Personal projects, printed after the experience; left out when none. */
  projects?: DraftProject[];
  education: DraftLine[];
  languages: DraftLine[];
};

export const LINE_SECTIONS = ["header", "summary", "skills", "education", "languages"] as const;
export type LineSection = (typeof LINE_SECTIONS)[number];

const HEADINGS: Record<Exclude<LineSection, "header">, string> = {
  summary: "Professional Summary",
  skills: "Skills",
  education: "Education",
  languages: "Languages",
};
const EXPERIENCE = "Professional Experience";
const PROJECTS = "Projects";
export const EARLIER_ROLES = "Earlier roles";

// ---------------------------------------------------------------- paths

export function cvsDir(dataRoot: string = resolveDataRoot()): string {
  return dataFolder(dataRoot).cvs;
}

/**
 * What a CV is for: a saved job (`JOB-…`) or a generic CV's saved setup
 * (`SETUP-…`, roadmap 1.7). Its files share one slug: `JOB-X` → `X`,
 * `SETUP-X` → `GENERIC-X`, so `cvs/CV-X.md` or `cvs/CV-GENERIC-X.md`.
 */
export const TARGET_ID = /^(?:JOB|SETUP)-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

export function isSetupId(target: string): boolean {
  return target.startsWith("SETUP-");
}

export function targetSlug(target: string): string {
  return isSetupId(target) ? `GENERIC-${target.slice("SETUP-".length)}` : target.replace(/^JOB-/, "");
}

export function cvDraftId(target: string): string {
  return `CV-${targetSlug(target)}`;
}

// ---------------------------------------------------------------- dates

const MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatRoleDate(value: string): string {
  if (value === "present") return "Present";
  const m = value.match(/^(\d{4})-(\d{2})/);
  return m ? `${MONTHS[Number(m[2])]} ${m[1]}` : value;
}

// ---------------------------------------------------------------- checks while editing

/** `not-in-fit`: the current selection does not allow a citation. `not-allowed`: any other finding. */
export type DraftIssueCode = "not-allowed" | "not-in-fit";

export type DraftIssue = {
  code: DraftIssueCode;
  level: "error" | "warning" | "note";
  /** `summary.0`, `skills.2`, `role.ROLE-X.1`, `role.ROLE-X` (heading), `project.0.1` ... */
  at: string;
  message: string;
  claims?: string[];
};

// ---------------------------------------------------------------- printed parts

const years = (dates: string) => dates.replace(/(?:[A-Z][a-z]+ )?(\d{4})/g, "$1");

/**
 * The one line the condensed Roles print as, oldest last:
 * `Flash Developer, Northwind Studio (2006–2010); Flash Developer, Contoso Software (2004–2006)`.
 */
export function earlierRolesText(draft: Pick<CvDraft, "roles" | "condensed">): string {
  const ids = new Set(draft.condensed ?? []);
  return draft.roles
    .filter((r) => ids.has(r.role))
    .map((r) => {
      const [employer = r.heading, ...title] = r.heading.split(" — ");
      return `${title.length ? `${title.join(" — ")}, ${employer}` : employer} (${years(r.dates)})`;
    })
    .join("; ");
}

/**
 * Why `condensed` can't stand, or undefined: every id names a Role of the
 * draft, those Roles have no bullets, and they are the oldest ones (a run at
 * the end), so the printed order stays the Roles' order.
 */
export function condensedProblem(draft: Pick<CvDraft, "roles" | "condensed">): string | undefined {
  const ids = draft.condensed ?? [];
  if (!ids.length) return undefined;
  const unknown = ids.filter((id) => !draft.roles.some((r) => r.role === id));
  if (unknown.length) return `Not a Role of this draft: ${unknown.join(", ")}.`;
  const withLines = draft.roles.filter((r) => ids.includes(r.role) && r.bullets.length);
  if (withLines.length) return `A condensed Role prints no lines: delete the lines of ${withLines.map((r) => r.heading).join(", ")} or keep it as a heading.`;
  const tail = draft.roles.slice(draft.roles.length - ids.length).map((r) => r.role);
  if (!ids.every((id) => tail.includes(id)))
    return `Only the oldest Roles can be condensed, a run at the end of the experience: ${tail.map((id) => draft.roles.find((r) => r.role === id)!.heading).join(", ")}.`;
  return undefined;
}

// ---------------------------------------------------------------- Markdown file

const CITE = /\s*<!--\s*([A-Z0-9 -]*?)\s*-->\s*$/;

export function cite(l: DraftLine, bullet = false): string {
  const ids = l.claims.length ? ` <!-- ${l.claims.join(" ")} -->` : "";
  return `${bullet ? "- " : ""}${l.text}${ids}`;
}

export function parseLine(raw: string): DraftLine {
  const m = raw.match(CITE);
  const text = (m ? raw.slice(0, m.index) : raw).replace(/^- /, "").trim();
  return { text, claims: m ? m[1]!.split(/\s+/).filter(Boolean) : [] };
}

/**
 * The draft as Markdown. `printed`: as the CV prints (export and critique):
 * the condensed Roles become one `**Earlier roles:** …` line at the end of the
 * experience. The draft file keeps each Role's heading, so it reads back.
 */
export function draftToMarkdown(draft: CvDraft, options: { printed?: boolean; omitEmpty?: boolean } = {}): string {
  const [name, ...rest] = draft.header;
  const out: string[] = [];
  if (name) out.push(`# ${cite(name)}`);
  out.push(...rest.map((l) => cite(l)));
  const section = (key: Exclude<LineSection, "header">, bullets = false) => {
    if (options.omitEmpty && !draft[key].length) return;
    out.push("", `## ${HEADINGS[key]}`, "");
    out.push(...draft[key].map((l) => cite(l, bullets)));
  };
  section("summary");
  section("skills", true);
  if (!options.omitEmpty || draft.roles.length) out.push("", `## ${EXPERIENCE}`);
  const condensed = new Set(options.printed ? (draft.condensed ?? []) : []);
  for (const r of draft.roles) {
    if (condensed.has(r.role)) continue;
    out.push("", `### ${cite({ text: r.heading, claims: [r.role, ...r.claims] })}`, r.dates);
    if (r.bullets.length) out.push("", ...r.bullets.map((l) => cite(l, true)));
  }
  if (condensed.size) {
    const claims = draft.roles.filter((r) => condensed.has(r.role)).flatMap((r) => [r.role, ...r.claims]);
    out.push("", cite({ text: `**${EARLIER_ROLES}:** ${earlierRolesText(draft)}`, claims }));
  }
  const projects = draft.projects ?? [];
  if (projects.length) {
    out.push("", `## ${PROJECTS}`);
    for (const p of projects) {
      out.push("", `### ${p.name}`);
      if (p.dates) out.push(p.dates);
      if (p.bullets.length) out.push("", ...p.bullets.map((l) => cite(l, true)));
    }
  }
  section("education");
  section("languages");
  return out.join("\n");
}

export function markdownToDraft(meta: Omit<CvDraft, LineSection | "roles">, body: string): CvDraft {
  const draft: CvDraft = { ...meta, header: [], summary: [], skills: [], roles: [], education: [], languages: [] };
  const byHeading = new Map(Object.entries(HEADINGS).map(([k, v]) => [v, k as LineSection]));
  let section: LineSection | "experience" | "projects" = "header";
  let role: DraftRole | undefined;
  let project: DraftProject | undefined;
  for (const raw of body.split("\n")) {
    const lineText = raw.trimEnd();
    if (!lineText.trim()) continue;
    if (lineText.startsWith("## ")) {
      const title = lineText.slice(3).trim();
      section = title === EXPERIENCE ? "experience" : title === PROJECTS ? "projects" : (byHeading.get(title) ?? section);
      role = undefined;
      project = undefined;
      continue;
    }
    if (section === "projects") {
      if (lineText.startsWith("### ")) {
        project = { name: lineText.slice(4).trim(), dates: "", bullets: [] };
        (draft.projects ??= []).push(project);
      } else if (project && lineText.startsWith("- ")) project.bullets.push(parseLine(lineText));
      else if (project && !project.dates && !project.bullets.length) project.dates = lineText.trim();
      continue;
    }
    if (section === "experience") {
      if (lineText.startsWith("### ")) {
        const h = parseLine(lineText.slice(4));
        const [roleId = "", ...claims] = h.claims;
        role = { role: roleId, heading: h.text, dates: "", claims, bullets: [] };
        draft.roles.push(role);
      } else if (role && lineText.startsWith("- ")) role.bullets.push(parseLine(lineText));
      else if (role && !role.dates) role.dates = lineText.trim();
      continue;
    }
    const l = parseLine(section === "header" ? lineText.replace(/^# /, "") : lineText);
    draft[section].push(l);
  }
  return draft;
}
