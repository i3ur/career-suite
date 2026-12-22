import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./bank-v2/file.ts";
import type { BankV2, Claim, Role } from "./bank-v2/read.ts";
import { approvalHash } from "./bank-v2/wording.ts";
import { resolveDataRoot } from "./data-root.ts";
import { fitClaims, type Fit, type JobRequirement } from "./jobs.ts";
import { dataFolder } from "./data-folder.ts";
import { fieldList, fieldText } from "./fields.ts";

/**
 * Job CV drafts (roadmap 1.4). A draft is built only from the Claims its job's
 * fit allows (`fitClaims`) plus the fixed parts every CV has (name, contact,
 * education, languages, and each Role's title and dates), then edited by hand.
 * Every line keeps the Claims it cites.
 *
 *   cvs/CV-<job>.md   frontmatter: job, fit (the check it was drafted from),
 *                     added (Claims the user added to this CV on purpose),
 *                     condensed (the oldest Roles, printed as one "Earlier
 *                     roles" line), relocation, revision, created, edited.
 *                     Body: the CV as Markdown; each line ends with the ids it
 *                     cites in an HTML comment, `text <!-- CLM-A CLM-B -->`.
 *                     An optional `## Projects` section after the experience
 *                     holds personal projects: `### name`, its dates, its lines.
 *
 * Which Claim goes where follows Career Tracker's `create-cv-for-jd` with a
 * confirmed fit matrix and default placements, so both cite the same entities
 * for the same Claim list (checked in 1.4, before Career Tracker's CV commands retired).
 *
 * The fit model is not stable, so two things keep a draft usable across fits:
 * the user may add an approved, CV-eligible Claim to one draft on purpose
 * (`added`, never by editing the fit), and a Claim a saved draft already cites
 * that a new fit left out is kept with a warning (`not-in-fit`) instead of
 * refused. The review's code check still flags it until the user adds it or
 * deletes the line, so nothing outside the fit is approved by accident.
 */

export type DraftLine = {
  text: string;
  /** Claim ids the line cites; a role heading also lists its Role id first. */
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
   * Claims the user added to this draft on purpose, beyond its fit or setup
   * (approved and CV-eligible when added). They stay allowed whatever a new fit picks.
   */
  added?: string[];
  /**
   * "agent": the agent picked this draft's lines from the whole bank (the
   * cv-draft skill, from a `--skeleton` draft), so it may cite any CV-eligible
   * Claim (`agentAllowed`), not only its fit's. Unset: code placed the fit's Claims.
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

/** The job or setup a draft is for. */
export function draftTarget(draft: Pick<CvDraft, "job" | "setup">): string {
  return draft.setup || draft.job;
}

// ---------------------------------------------------------------- what a job CV may cite

const PROFILE_TAGS = ["identity", "contact", "education", "language"];
const ROLE_META = /^CLM-[A-Z0-9]+-(TITLE|DATES|LOCATION)-01$/;
const RELOCATION = "CLM-PROFILE-RELOCATION-01";
const IDENTITY_ORDER = ["NAME", "LOCATION", "CITIZENSHIP", "RELOCATION"];
const MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const tags = (c: Claim): string[] => c.role_tags ?? [];
const hasTag = (c: Claim, tag: string): boolean => tags(c).includes(tag);
const isProfile = (c: Claim): boolean => tags(c).some((t) => PROFILE_TAGS.includes(t));
const isHeading = (c: Claim): boolean => ROLE_META.test(c.id) && !isProfile(c);
const isSummaryClass = (c: Claim): boolean =>
  c.id.startsWith("CLM-SUMMARY-") || c.id.startsWith("CLM-TENURE-") || (c.id.startsWith("CLM-PROFILE-") && !isProfile(c));
const isSkill = (c: Claim): boolean => c.id.startsWith("CLM-SKILL-") || hasTag(c, "skill");
const isBullet = (c: Claim): boolean => !c.id.startsWith("CLM-TENURE-") && !ROLE_META.test(c.id);

/**
 * Claims a job CV may print, as Career Tracker decides it: public_cv, plus
 * application_only identity and contact Claims (not the company-fit CLM-APP-*).
 */
export function cvEligible(bank: BankV2): Map<string, Claim> {
  const out = new Map<string, Claim>();
  for (const c of bank.claims()) {
    const ok =
      c.visibility === "public_cv" ||
      (c.visibility === "application_only" && !c.id.startsWith("CLM-APP-") && (hasTag(c, "identity") || hasTag(c, "contact")));
    if (ok) out.set(c.id, c);
  }
  return out;
}

/**
 * Claims a Summary line may cite whatever the fit picks: every CV-eligible
 * Claim with approved wordings, except the fixed profile parts (name, contact,
 * education, languages). The Summary sums up the whole career, so it may draw
 * on Summary and tenure Claims a requirement-by-requirement fit never matches;
 * the review judge checks each sentence against what it cites.
 */
export function summaryCitable(bank: BankV2): Set<string> {
  return new Set([...cvEligible(bank).values()].filter((c) => !isProfile(c) && wordingApproved(c)).map((c) => c.id));
}

/** What a line in `section` may cite: `allowed`, plus `summaryCitable` for a Summary line. */
export function citableIn(section: string, allowed: Set<string>, summary: Set<string>): Set<string> {
  return section === "summary" ? new Set([...allowed, ...summary]) : allowed;
}

function profileClaims(eligible: Map<string, Claim>, relocation: boolean): Claim[] {
  return [...eligible.values()].filter((c) => isProfile(c) && (relocation || c.id !== RELOCATION));
}

/**
 * The lines under a CV's or letter's name: name first, then location,
 * citizenship, relocation (only when asked) and the contact lines.
 */
export function headerLines(bank: BankV2, relocation: boolean): DraftLine[] {
  const profile = profileClaims(cvEligible(bank), relocation);
  const identityRank = (c: Claim) => {
    const i = IDENTITY_ORDER.findIndex((t) => c.id.includes(`-${t}-`));
    return i < 0 ? IDENTITY_ORDER.length : i;
  };
  const identity = profile
    .filter((c) => hasTag(c, "identity"))
    .sort((a, b) => identityRank(a) - identityRank(b) || a.id.localeCompare(b.id));
  const contact = profile.filter((c) => hasTag(c, "contact")).sort((a, b) => a.id.localeCompare(b.id));
  return [...identity, ...contact].map(line);
}

/** Roles, most recent first. */
function rolesByStart(bank: BankV2): Role[] {
  return [...bank.roles()].sort((a, b) => String(b.start).localeCompare(String(a.start)));
}

function roleOf(c: Claim, roles: Role[]): string | undefined {
  const links = c.links ?? [];
  return roles.find((r) => links.includes(r.id))?.id;
}

function headingClaims(eligible: Map<string, Claim>, roleId: string): Claim[] {
  return [...eligible.values()].filter((c) => (c.links ?? []).includes(roleId) && isHeading(c)).sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Every Claim a draft for this fit may cite: the fixed parts (profile Claims
 * and each Role's heading Claims; relocation only when asked) and the fit's
 * Claims. Ids the bank no longer has as eligible are left out.
 */
export function allowedClaims(bank: BankV2, fit: Fit, relocation: boolean): Set<string> {
  return allowedFrom(bank, fitClaims(fit), relocation);
}

/**
 * What a draft the agent picked (`selection: "agent"`) may cite: every
 * CV-eligible Claim, the relocation line only when asked. Wording approval is
 * warned per line (`wording-not-approved`), as for a fit's Claims.
 */
export function agentAllowed(bank: BankV2, relocation: boolean): Set<string> {
  return allowedFrom(bank, [...cvEligible(bank).keys()].filter((id) => relocation || id !== RELOCATION), relocation);
}

/** The same for any Claim list: a job's fit Claims or a generic CV's setup Claims. */
export function allowedFrom(bank: BankV2, claims: Iterable<string>, relocation: boolean): Set<string> {
  const eligible = cvEligible(bank);
  const out = new Set<string>();
  for (const c of eligible.values()) if (isProfile(c) && (relocation || c.id !== RELOCATION)) out.add(c.id);
  for (const r of bank.roles()) for (const c of headingClaims(eligible, r.id)) out.add(c.id);
  for (const id of claims) if (eligible.has(id)) out.add(id);
  return out;
}

// ---------------------------------------------------------------- building a draft

export function claimText(c: Pick<Claim, "wording" | "statement">): string {
  return c.wording?.[0] ?? c.statement;
}

export function formatRoleDate(value: string): string {
  if (value === "present") return "Present";
  const m = value.match(/^(\d{4})-(\d{2})/);
  return m ? `${MONTHS[Number(m[2])]} ${m[1]}` : value;
}

type Placement = "header" | "summary" | "skills" | "role";

function placement(c: Claim, roles: Role[]): Placement {
  if (isProfile(c)) return "header";
  if (isSummaryClass(c)) return "summary";
  if (isSkill(c)) return "skills";
  if (roleOf(c, roles) && isBullet(c)) return "role";
  return "summary";
}

/** The fit's strong and partial lines, must-haves first, posting order inside. */
function orderedLines(fit: Fit, requirements: JobRequirement[] | undefined): Fit["lines"] {
  const need = new Map((requirements ?? []).map((r) => [r.id, r.need]));
  const rank = (ref: string) => (need.get(ref) === "nice" ? 1 : 0);
  return fit.lines.filter((l) => l.verdict !== "gap").sort((a, b) => rank(a.ref) - rank(b.ref));
}

const line = (c: Claim): DraftLine => ({ text: claimText(c), claims: [c.id] });

export function buildDraft(options: {
  bank: BankV2;
  today: string;
  relocation?: boolean;
  headline?: string;
  descriptor?: string;
  /** Claims the user added on purpose: kept, and placed after the fit's or setup's. */
  added?: string[];
} & (
  | { fit: Fit; requirements?: JobRequirement[] }
  /** A generic CV (roadmap 1.7): its setup's Claims, in the setup's order. */
  | { setup: { id: string; claims: string[] } }
)): CvDraft {
  const { bank, today } = options;
  const relocation = options.relocation ?? false;
  const eligible = cvEligible(bank);
  const roles = rolesByStart(bank);

  const added = [...new Set(options.added ?? [])];
  const ordered = [
    ...("fit" in options ? orderedLines(options.fit, options.requirements).flatMap((l) => l.claims) : options.setup.claims),
    ...added,
  ];
  const placed: Record<Placement, string[]> = { header: [], summary: [], skills: [], role: [] };
  for (const id of ordered) {
    const c = eligible.get(id);
    if (!c) continue;
    const where = placement(c, roles);
    if (!placed[where].includes(id)) placed[where].push(id);
  }
  const get = (id: string) => eligible.get(id)!;

  const profile = profileClaims(eligible, relocation);
  const byId = (a: Claim, b: Claim) => a.id.localeCompare(b.id);
  const education = profile.filter((c) => hasTag(c, "education")).sort(byId);
  const languages = profile.filter((c) => hasTag(c, "language")).sort(byId);

  const perRole = new Map<string, Claim[]>();
  const summary = placed.summary.map(get);
  for (const id of placed.role) {
    const c = get(id);
    const role = roleOf(c, roles)!;
    perRole.set(role, [...(perRole.get(role) ?? []), c]);
  }
  // Only the Summary Claims the fit or setup picks; a job CV's Summary is written by the summary writer (the CV app's summary.ts).
  const summaryClaims = summary;

  const draftRoles: DraftRole[] = [];
  for (const r of roles) {
    const heading = headingClaims(eligible, r.id);
    const bullets = (perRole.get(r.id) ?? []).filter(isBullet);
    if (!heading.length && !bullets.length) continue;
    draftRoles.push({
      role: r.id,
      heading: `${r.employer} — ${r.title}`,
      dates: `${formatRoleDate(String(r.start))}–${formatRoleDate(String(r.end))}`,
      claims: heading.map((c) => c.id),
      bullets: bullets.map(line),
    });
  }

  const target = "fit" in options ? options.fit.job : options.setup.id;
  return {
    id: cvDraftId(target),
    job: "fit" in options ? options.fit.job : "",
    setup: "fit" in options ? "" : options.setup.id,
    fit: "fit" in options ? options.fit.checked : "",
    ...(added.length ? { added } : {}),
    headline: options.headline ?? "",
    descriptor: options.descriptor ?? "",
    relocation,
    revision: 1,
    created: today,
    edited: today,
    header: headerLines(bank, relocation),
    summary: summaryClaims.map(line),
    skills: placed.skills.map(get).map(line),
    roles: draftRoles,
    education: education.map(line),
    languages: languages.map(line),
  };
}

/**
 * A job CV's skeleton for the agent to fill (the cv-draft skill): the fixed
 * parts only (header, education, languages, every Role's heading and dates),
 * no Summary, skills or bullets. Marked `selection: "agent"`.
 */
export function skeletonDraft(options: { bank: BankV2; fit: Fit; today: string; relocation?: boolean; headline?: string; descriptor?: string }): CvDraft {
  const { fit, ...rest } = options;
  return { ...buildDraft({ ...rest, fit: { ...fit, lines: [] } }), selection: "agent" };
}

/**
 * Claims a saved draft cites that it may keep citing although `allowed` lacks
 * them: still CV-eligible in the bank (a Claim gone from the bank or hidden is
 * never kept). A Summary citation the Summary rule allows (`summaryCitable`)
 * keeps nothing: it would let other lines cite that Claim too.
 */
export function keptClaims(draft: CvDraft, bank: BankV2, allowed: Set<string>): Set<string> {
  const eligible = cvEligible(bank);
  const summary = summaryCitable(bank);
  const inSummary = new Set(draft.summary.flatMap((l) => l.claims));
  const elsewhere = new Set(draftClaims({ ...draft, summary: [] }));
  return new Set(
    draftClaims(draft).filter((id) => !allowed.has(id) && eligible.has(id) && (elsewhere.has(id) || (inSummary.has(id) && !summary.has(id)))),
  );
}

/** Every id a draft cites, Role ids excluded. */
export function draftClaims(draft: CvDraft): string[] {
  const ids = [
    ...LINE_SECTIONS.flatMap((s) => draft[s].flatMap((l) => l.claims)),
    ...draft.roles.flatMap((r) => [...r.claims, ...r.bullets.flatMap((l) => l.claims)]),
    ...(draft.projects ?? []).flatMap((p) => p.bullets.flatMap((l) => l.claims)),
  ];
  return [...new Set(ids)];
}

// ---------------------------------------------------------------- checks while editing

export type DraftIssueCode =
  /** Cites a Claim the job's fit does not allow (error: saving is refused). */
  | "not-allowed"
  /**
   * Cites a Claim the saved draft already cited that the job's fit no longer
   * picks (warning: saving keeps it; the review flags it until it is added or deleted).
   */
  | "not-in-fit"
  /** The line cites no Claim (warning). */
  | "no-claim"
  /** A project line cites a Claim of a Role: it belongs under that Role (warning). */
  | "project-role"
  /** A cited Claim's wordings are not approved, or changed since (warning, as the commit hook). */
  | "wording-not-approved"
  /** The text is none of its Claim's approved wordings: your wording, for review (note). */
  | "edited";

export type DraftIssue = {
  code: DraftIssueCode;
  level: "error" | "warning" | "note";
  /** `summary.0`, `skills.2`, `role.ROLE-X.1`, `role.ROLE-X` (heading), `project.0.1` ... */
  at: string;
  message: string;
  claims?: string[];
};

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

export function wordingApproved(c: Claim): boolean {
  return !!c.approved && c.approved === approvalHash(c.statement, c.wording ?? []);
}

/**
 * What a draft's lines cite, checked against the fit and the bank. Code never
 * judges wording itself: a line in your own words is only noted, for review.
 * `kept`: Claims the saved draft already cites (`keptClaims`); outside `allowed`
 * they are a warning, not an error, so a new fit can't make the draft unsavable.
 */
export function checkDraft(draft: CvDraft, bank: BankV2, allowed: Set<string>, kept: Set<string> = new Set()): DraftIssue[] {
  const eligible = cvEligible(bank);
  const issues: DraftIssue[] = [];
  const summary = summaryCitable(bank);
  const checkLine = (at: string, l: DraftLine, owned = true) => {
    const may = citableIn(at.split(".")[0]!, allowed, summary);
    const outside = l.claims.filter((id) => !may.has(id));
    const keep = outside.filter((id) => kept.has(id));
    const bad = outside.filter((id) => !kept.has(id));
    if (bad.length)
      issues.push({ code: "not-allowed", level: "error", at, claims: bad, message: `Not a Claim this job's fit allows: ${bad.join(", ")}.` });
    if (keep.length)
      issues.push({
        code: "not-in-fit",
        level: "warning",
        at,
        claims: keep,
        message: `The latest fit no longer picks ${keep.join(", ")}; the draft keeps it. Add it to this CV on purpose (claim add) or delete the line: the review flags it until then.`,
      });
    if (!l.claims.length) issues.push({ code: "no-claim", level: "warning", at, message: "This line cites no Claim." });
    const cited = l.claims.map((id) => eligible.get(id)).filter((c): c is Claim => !!c);
    const unapproved = cited.filter((c) => !wordingApproved(c)).map((c) => c.id);
    if (unapproved.length)
      issues.push({
        code: "wording-not-approved",
        level: "warning",
        at,
        claims: unapproved,
        message: `Wording not approved (or changed since): ${unapproved.join(", ")}. Use the bank-wording skill, then bank approve.`,
      });
    // A Claim with no wordings prints its statement; the missing approval is warned above.
    const printable = (c: Claim) => (c.wording?.length ? c.wording : [c.statement]).map(norm);
    if (owned && cited.length && !cited.some((c) => printable(c).includes(norm(l.text))))
      issues.push({ code: "edited", level: "note", at, message: "Your own wording, not an approved one: review checks it (roadmap 1.5)." });
  };
  for (const s of LINE_SECTIONS) draft[s].forEach((l, i) => checkLine(`${s}.${i}`, l));
  for (const r of draft.roles) {
    // The heading text comes from the Role, not a wording.
    checkLine(`role.${r.role}`, { text: r.heading, claims: r.claims }, false);
    r.bullets.forEach((l, i) => checkLine(`role.${r.role}.${i}`, l));
  }
  const roles = [...bank.roles()];
  (draft.projects ?? []).forEach((p, n) =>
    p.bullets.forEach((l, i) => {
      const at = `project.${n}.${i}`;
      checkLine(at, l);
      const owned = l.claims.filter((id) => {
        const c = eligible.get(id);
        return c && !isProfile(c) && roleOf(c, roles);
      });
      if (owned.length)
        issues.push({
          code: "project-role",
          level: "warning",
          at,
          claims: owned,
          message: `${owned.join(", ")} belong${owned.length === 1 ? "s" : ""} to a Role: put the line under that Role, not in Projects.`,
        });
    }),
  );
  return issues;
}

// ---------------------------------------------------------------- printed parts

/** A project's heading as printed: `name (dates)`, or the name alone. */
export function projectHeading(p: Pick<DraftProject, "name" | "dates">): string {
  return p.dates ? `${p.name} (${p.dates})` : p.name;
}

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

const CV_ORDER = ["job", "setup", "fit", "selection", "added", "condensed", "relocation", "headline", "descriptor", "revision", "created", "edited"] as const;

export function draftToEntity(draft: CvDraft): EntityFile {
  const fields: Fields = {};
  // A job CV has no setup and a generic CV no job or fit; empty fields are left out.
  if (draft.job) fields.job = draft.job;
  if (draft.setup) fields.setup = draft.setup;
  if (draft.fit) fields.fit = draft.fit;
  if (draft.selection) fields.selection = draft.selection;
  if (draft.added?.length) fields.added = draft.added;
  if (draft.condensed?.length) fields.condensed = draft.condensed;
  fields.relocation = String(draft.relocation);
  if (draft.headline) fields.headline = draft.headline;
  if (draft.descriptor) fields.descriptor = draft.descriptor;
  Object.assign(fields, { revision: String(draft.revision), created: draft.created, edited: draft.edited });
  return { id: draft.id, kind: "cv", fields, body: draftToMarkdown(draft) };
}

export function entityToDraft(entity: EntityFile): CvDraft {
  const f = entity.fields;
  return markdownToDraft(
    {
      id: entity.id,
      job: fieldText(f.job),
      setup: fieldText(f.setup),
      fit: fieldText(f.fit),
      ...(fieldText(f.selection) === "agent" ? { selection: "agent" as const } : {}),
      ...(fieldList(f.added).length ? { added: fieldList(f.added) } : {}),
      ...(fieldList(f.condensed).length ? { condensed: fieldList(f.condensed) } : {}),
      headline: fieldText(f.headline),
      descriptor: fieldText(f.descriptor),
      relocation: fieldText(f.relocation) === "true",
      revision: Number(fieldText(f.revision)) || 1,
      created: fieldText(f.created),
      edited: fieldText(f.edited),
    },
    entity.body,
  );
}

export function readDraft(target: string, dir: string = cvsDir()): CvDraft | undefined {
  const path = join(dir, `${cvDraftId(target)}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "cv" ? entityToDraft(entity) : undefined;
}

export function writeDraft(draft: CvDraft, dir: string = cvsDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${draft.id}.md`);
  writeFileSync(path, serializeEntity(draftToEntity(draft), { fieldOrder: CV_ORDER }));
  return path;
}
