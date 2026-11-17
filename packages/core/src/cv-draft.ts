import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Fields } from "./bank-v2/file.ts";
import type { BankV2, Claim, Role } from "./bank-v2/read.ts";
import { approvalHash } from "./bank-v2/wording.ts";
import { resolveDataRoot } from "./data-root.ts";
import { fitClaims, type Fit, type JobRequirement } from "./jobs.ts";

/**
 * Job CV drafts (roadmap 1.4). A draft is built only from the Claims its job's
 * fit allows (`fitClaims`) plus the fixed parts every CV has (name, contact,
 * education, languages, and each Role's title and dates), then edited by hand.
 * Every line keeps the Claims it cites.
 *
 *   cvs/CV-<job>.md   frontmatter: job, fit (the check it was drafted from),
 *                     relocation, revision, created, edited.
 *                     Body: the CV as Markdown; each line ends with the ids it
 *                     cites in an HTML comment, `text <!-- CLM-A CLM-B -->`.
 *
 * Which Claim goes where follows Career Tracker's `create-cv-for-jd` with a
 * confirmed fit matrix and default placements, so both cite the same entities
 * for the same Claim list (`npm run cv:compare`).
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

export type CvDraft = {
  id: string;
  job: string;
  /** Date of the fit check it was drafted from. */
  fit: string;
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

// ---------------------------------------------------------------- paths

export function cvsDir(dataRoot: string = resolveDataRoot()): string {
  return join(dataRoot, "cvs");
}

export function cvDraftId(jobId: string): string {
  return `CV-${jobId.replace(/^JOB-/, "")}`;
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
  const eligible = cvEligible(bank);
  const out = new Set<string>();
  for (const c of eligible.values()) if (isProfile(c) && (relocation || c.id !== RELOCATION)) out.add(c.id);
  for (const r of bank.roles()) for (const c of headingClaims(eligible, r.id)) out.add(c.id);
  for (const id of fitClaims(fit)) if (eligible.has(id)) out.add(id);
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
  fit: Fit;
  requirements?: JobRequirement[];
  relocation?: boolean;
  today: string;
}): CvDraft {
  const { bank, fit, today } = options;
  const relocation = options.relocation ?? false;
  const eligible = cvEligible(bank);
  const roles = rolesByStart(bank);

  const placed: Record<Placement, string[]> = { header: [], summary: [], skills: [], role: [] };
  for (const l of orderedLines(fit, options.requirements)) {
    for (const id of l.claims) {
      const c = eligible.get(id);
      if (!c) continue;
      const where = placement(c, roles);
      if (!placed[where].includes(id)) placed[where].push(id);
    }
  }
  const get = (id: string) => eligible.get(id)!;

  const profile = [...eligible.values()].filter((c) => isProfile(c) && (relocation || c.id !== RELOCATION));
  const identityRank = (c: Claim) => {
    const i = IDENTITY_ORDER.findIndex((t) => c.id.includes(`-${t}-`));
    return i < 0 ? IDENTITY_ORDER.length : i;
  };
  const identity = profile
    .filter((c) => hasTag(c, "identity"))
    .sort((a, b) => identityRank(a) - identityRank(b) || a.id.localeCompare(b.id));
  const byId = (a: Claim, b: Claim) => a.id.localeCompare(b.id);
  const contact = profile.filter((c) => hasTag(c, "contact")).sort(byId);
  const education = profile.filter((c) => hasTag(c, "education")).sort(byId);
  const languages = profile.filter((c) => hasTag(c, "language")).sort(byId);

  const perRole = new Map<string, Claim[]>();
  const summary = placed.summary.map(get);
  for (const id of placed.role) {
    const c = get(id);
    const role = roleOf(c, roles)!;
    perRole.set(role, [...(perRole.get(role) ?? []), c]);
  }
  // No Summary Claim serves a requirement: lead with the strongest bullets.
  const summaryClaims = summary.length ? summary : placed.role.slice(0, 2).map(get);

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

  return {
    id: cvDraftId(fit.job),
    job: fit.job,
    fit: fit.checked,
    relocation,
    revision: 1,
    created: today,
    edited: today,
    header: [...identity, ...contact].map(line),
    summary: summaryClaims.map(line),
    skills: placed.skills.map(get).map(line),
    roles: draftRoles,
    education: education.map(line),
    languages: languages.map(line),
  };
}

/** Every id a draft cites, Role ids excluded. */
export function draftClaims(draft: CvDraft): string[] {
  const ids = [
    ...LINE_SECTIONS.flatMap((s) => draft[s].flatMap((l) => l.claims)),
    ...draft.roles.flatMap((r) => [...r.claims, ...r.bullets.flatMap((l) => l.claims)]),
  ];
  return [...new Set(ids)];
}

// ---------------------------------------------------------------- checks while editing

export type DraftIssueCode =
  /** Cites a Claim the job's fit does not allow (error: saving is refused). */
  | "not-allowed"
  /** The line cites no Claim (warning). */
  | "no-claim"
  /** A cited Claim's wordings are not approved, or changed since (warning, as the commit hook). */
  | "wording-not-approved"
  /** The text is none of its Claim's approved wordings: your wording, for review (note). */
  | "edited";

export type DraftIssue = {
  code: DraftIssueCode;
  level: "error" | "warning" | "note";
  /** `summary.0`, `skills.2`, `role.ROLE-X.1`, `role.ROLE-X` (heading) ... */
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
 */
export function checkDraft(draft: CvDraft, bank: BankV2, allowed: Set<string>): DraftIssue[] {
  const eligible = cvEligible(bank);
  const issues: DraftIssue[] = [];
  const checkLine = (at: string, l: DraftLine, owned = true) => {
    const bad = l.claims.filter((id) => !allowed.has(id));
    if (bad.length)
      issues.push({ code: "not-allowed", level: "error", at, claims: bad, message: `Not a Claim this job's fit allows: ${bad.join(", ")}.` });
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
  return issues;
}

// ---------------------------------------------------------------- Markdown file

const CITE = /\s*<!--\s*([A-Z0-9 -]*?)\s*-->\s*$/;

function cite(l: DraftLine, bullet = false): string {
  const ids = l.claims.length ? ` <!-- ${l.claims.join(" ")} -->` : "";
  return `${bullet ? "- " : ""}${l.text}${ids}`;
}

function parseLine(raw: string): DraftLine {
  const m = raw.match(CITE);
  const text = (m ? raw.slice(0, m.index) : raw).replace(/^- /, "").trim();
  return { text, claims: m ? m[1]!.split(/\s+/).filter(Boolean) : [] };
}

export function draftToMarkdown(draft: CvDraft): string {
  const [name, ...rest] = draft.header;
  const out: string[] = [];
  if (name) out.push(`# ${cite(name)}`);
  out.push(...rest.map((l) => cite(l)));
  const section = (key: Exclude<LineSection, "header">, bullets = false) => {
    out.push("", `## ${HEADINGS[key]}`, "");
    out.push(...draft[key].map((l) => cite(l, bullets)));
  };
  section("summary");
  section("skills", true);
  out.push("", `## ${EXPERIENCE}`);
  for (const r of draft.roles) {
    out.push("", `### ${cite({ text: r.heading, claims: [r.role, ...r.claims] })}`, r.dates);
    if (r.bullets.length) out.push("", ...r.bullets.map((l) => cite(l, true)));
  }
  section("education");
  section("languages");
  return out.join("\n");
}

export function markdownToDraft(meta: Omit<CvDraft, LineSection | "roles">, body: string): CvDraft {
  const draft: CvDraft = { ...meta, header: [], summary: [], skills: [], roles: [], education: [], languages: [] };
  const byHeading = new Map(Object.entries(HEADINGS).map(([k, v]) => [v, k as LineSection]));
  let section: LineSection | "experience" = "header";
  let role: DraftRole | undefined;
  for (const raw of body.split("\n")) {
    const lineText = raw.trimEnd();
    if (!lineText.trim()) continue;
    if (lineText.startsWith("## ")) {
      const title = lineText.slice(3).trim();
      section = title === EXPERIENCE ? "experience" : (byHeading.get(title) ?? section);
      role = undefined;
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

const CV_ORDER = ["job", "fit", "relocation", "revision", "created", "edited"] as const;

export function draftToEntity(draft: CvDraft): EntityFile {
  return {
    id: draft.id,
    kind: "cv",
    fields: {
      job: draft.job,
      fit: draft.fit,
      relocation: String(draft.relocation),
      revision: String(draft.revision),
      created: draft.created,
      edited: draft.edited,
    },
    body: draftToMarkdown(draft),
  };
}

const str = (fields: Fields, key: string): string => {
  const v = fields[key];
  return typeof v === "string" ? v : "";
};

export function entityToDraft(entity: EntityFile): CvDraft {
  const f = entity.fields;
  return markdownToDraft(
    {
      id: entity.id,
      job: str(f, "job"),
      fit: str(f, "fit"),
      relocation: str(f, "relocation") === "true",
      revision: Number(str(f, "revision")) || 1,
      created: str(f, "created"),
      edited: str(f, "edited"),
    },
    entity.body,
  );
}

export function readDraft(jobId: string, dir: string = cvsDir()): CvDraft | undefined {
  const path = join(dir, `${cvDraftId(jobId)}.md`);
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
