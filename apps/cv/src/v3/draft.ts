import { cvDraftId, condensedProblem, earlierRolesText, formatRoleDate, isSetupId, jobFit, LINE_SECTIONS, numbersIn, v3,
  readJob, type CvDraft, type DraftIssue, type DraftLine, type DraftRole, type Fit, type ReviewFinding } from "@career/core";
import { currentFit, GapError } from "@career/gap-checker";
import { z } from "zod";
import type { DraftDeps } from "../draft.ts";
import type { DraftClaim, DraftView } from "../view.ts";
import { catalog, type Fact } from "./evidence.ts";
import { activeWordings, fits, setupFor, type Wording } from "./material.ts";
import { children, citationKey, digest, keyCitation, locations, plainLine, read, validTarget, write } from "./store.ts";

type Bank = v3.Snapshot;
export type Source = ReturnType<typeof draftSource>;
const relocation = "Open to relocation";
const relocationIntent = /\b(?:open|willing|available) to (?:relocat(?:e|ion)|move)\b/i;

export function draftSource(target: string, deps: DraftDeps, bank: Bank, fresh = false) {
  validTarget(target);
  if (isSetupId(target)) {
    const setup = setupFor(target, deps);
    if (!setup) throw new GapError("No matching Setup. Save a Setup for this generic target first.", 404);
    return { setup, title: setup.title };
  }
  const job = readJob(target, deps.jobsDir());
  if (!job) throw new GapError("No saved job " + target, 404);
  const fit = currentFit(target, deps, deps.gapBank?.(bank));
  if (fresh && (!fit?.input || jobFit(job, fit, []).stale)) throw new GapError("Run a fresh Fit check before selecting CV lines.", 409);
  return { job, fit, title: [job.title, job.company].filter(Boolean).join(" · ") };
}

function fitKeys(fit?: Fit) {
  return new Set(fit?.lines.flatMap(line => line.verdict === "gap" ? [] : (line.citations ?? []).map(citationKey)) ?? []);
}

export function loadSaved(target: string, deps: DraftDeps) {
  return read<CvDraft>(locations(deps).draft(target));
}

function formatDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : formatRoleDate(value);
}

function roles(bank: Bank, facts: Map<string, Fact>) {
  return bank.entities.flatMap(({ frontmatter: f }) => {
    if (f.kind !== "role") return [];
    const title = facts.get(f.id + ".title");
    const employer = facts.get(f.id + ".employer");
    if (!title || !employer) return [];
    const datePaths = v3.factPaths(bank.knowledge.get(f.id)).filter(path => /^when(\.|$)/.test(path));
    const dates = datePaths.map(field => facts.get(f.id + "." + field));
    if (dates.some(date => !date)) return [];
    return [{
      role: f.id, heading: employer.value + " — " + title.value,
      dates: dates.map(d => formatDate(String(d!.value))).join("–"),
      claims: [f.id + ".employer", f.id + ".title", ...datePaths.map(path => f.id + "." + path)], bullets: [],
    }] satisfies DraftRole[];
  }).sort((a, b) => {
    const from = (r: DraftRole) => String(facts.get(r.claims[2]!)?.value);
    return from(b).localeCompare(from(a)) || a.role.localeCompare(b.role);
  });
}

function profile(facts: Map<string, Fact>, pattern: RegExp): DraftLine[] {
  return [...facts].filter(([key]) => pattern.test(key)).map(([key, f]) => ({ text: String(f.value), claims: [key] }));
}

function roleFor(wording: Wording, facts: Map<string, Fact>) {
  if (wording.role) return wording.role;
  const sets = wording.citations.flatMap(c => {
    const role = facts.get(citationKey(c))?.context.role;
    return role?.ids.length ? [role] : [];
  });
  if (sets.some(role => role.status === "ambiguous")) return undefined;
  const ids = new Set(sets.flatMap(role => role.ids));
  return ids.size === 1 ? [...ids][0] : undefined;
}

export function plan(target: string, draft: CvDraft, bank: Bank, deps: DraftDeps) {
  const source = draftSource(target, deps, bank);
  const facts = catalog(bank);
  const active = activeWordings(bank, deps);
  const wordings = active.filter(w => fits(w, !source.setup));
  const byWording = new Map(wordings.map(w => [w.id, w]));
  const chosen = source.setup?.wordings.flatMap(id => byWording.get(id) ?? []) ?? [];
  const baseline = source.setup ? new Set(chosen.flatMap(w => [...w.citations.map(citationKey), ...(w.project ? [w.project + ".name"] : [])])) : fitKeys(source.fit);
  const fixed = new Set([...facts].flatMap(([key, fact]) => fact.kind === "person" ||
    (fact.kind === "role" && /^(title|employer|when)(\.|$)/.test(fact.path)) ? [key] : []));
  const allowed = draft.selection === "agent" && !source.setup ? new Set(facts.keys()) :
    new Set([...fixed, ...baseline, ...(draft.added ?? [])]);
  // A Project or Product name suits the Summary only when a line of this CV comes from it.
  const shown = new Set(allLines(draft).filter(l => !["summary", "headline", "descriptor"].includes(l.section)).flatMap(l => l.claims).flatMap(key => {
    const fact = facts.get(key);
    return fact ? [fact.citation.id, ...fact.context.project.ids, ...fact.context.product.ids] : [];
  }));
  const summary = new Set(wordings.filter(w => w.citations.some(c => !c.path || facts.get(citationKey(c))?.kind === "skill"))
    .flatMap(w => w.citations.map(citationKey)));
  for (const [key, fact] of facts) {
    if (["person", "role"].includes(fact.kind) && fact.path !== "body") summary.add(key);
    if (["project", "product"].includes(fact.kind) && fact.path === "name" && shown.has(fact.citation.id)) summary.add(key);
    if (fact.kind === "skill" && ["name", "aliases", "knowledge", "limitations"].includes(fact.path)) summary.add(key);
  }
  return { source, facts, active, wordings, chosen, allowed, summary };
}
type Plan = ReturnType<typeof plan>;

const keys = z.array(z.string());
const editLine = z.strictObject({ text: z.string(), claims: keys });
const editSchema = z.strictObject({
  headline: z.string().optional(), descriptor: z.string().optional(), headlineCitations: keys.optional(), descriptorCitations: keys.optional(),
  header: z.array(editLine), summary: z.array(editLine), skills: z.array(editLine), education: z.array(editLine), languages: z.array(editLine),
  condensed: keys.optional(), roles: z.record(z.string(), z.array(editLine)),
  projects: z.array(z.strictObject({ name: z.string(), dates: z.string(), claims: keys.optional(), bullets: z.array(editLine) })).optional(),
});

export function allLines(draft: CvDraft) {
  const lines = LINE_SECTIONS.flatMap(section => draft[section].map((line, i) => ({ ...line, at: section + "." + i, section: String(section) })));
  for (const section of ["headline", "descriptor"] as const) {
    if (draft[section]) lines.push({ at: section, section, text: draft[section], claims: draft[`${section}Citations`] ?? [] });
  }
  for (const role of draft.roles) {
    lines.push({ at: "role." + role.role, section: "role-heading", text: role.heading + " (" + role.dates + ")", claims: role.claims });
    for (const [i, line] of role.bullets.entries()) lines.push({ ...line, at: "role." + role.role + "." + i, section: "role" });
  }
  for (const [i, project] of (draft.projects ?? []).entries()) {
    lines.push({ at: "project." + i, section: "project-heading", text: [project.name, project.dates].filter(Boolean).join(" "), claims: project.claims ?? [] });
    for (const [j, line] of project.bullets.entries()) lines.push({ ...line, at: "project." + i + "." + j, section: "project" });
  }
  return lines;
}
export type Line = ReturnType<typeof allLines>[number];

export function exactWording(line: DraftLine, wordings: Wording[]) {
  const keys = [...line.claims].sort();
  return wordings.find(w => w.text === line.text && digest(w.citations.map(citationKey).sort()) === digest(keys));
}

/** The citations of a line that its section does not allow. The Summary may use more facts than the other lines. */
function notAllowed(line: Line, p: Plan) {
  const allowed = ["summary", "headline", "descriptor"].includes(line.section) ? p.summary : p.allowed;
  return line.claims.filter(key => !allowed.has(key));
}

export function allowedLine(line: Line, p: Plan) {
  return !notAllowed(line, p).length;
}

function matches(line: Line, facts: Fact[]) {
  return facts.length === 1 && String(facts[0]!.value) === line.text;
}

export function check(draft: CvDraft, p: Plan, bank: Bank): ReviewFinding[] {
  const issues: ReviewFinding[] = [];
  const headings = new Map(roles(bank, p.facts).map(role => [role.role, role]));
  for (const line of allLines(draft)) {
    const add = (code: ReviewFinding["code"], message: string) => issues.push({ at: line.at, code, message, claims: line.claims });
    if (line.section === "header" && draft.relocation && line.text === relocation && !line.claims.length) continue;
    if (!draft.relocation && relocationIntent.test(line.text))
      add("not-public", "Relocation can print only when you choose it for this CV.");
    if (!line.claims.length) {
      add("no-claim", "This line needs citations.");
      continue;
    }
    const facts = line.claims.flatMap(key => p.facts.get(key) ?? []);
    if (facts.length !== line.claims.length) {
      add("unknown-id", "Evidence is missing or no longer applicable.");
      continue;
    }
    if (!exactWording(line, p.wordings) && exactWording(line, p.active))
      add("not-public", "This Wording is not for this kind of CV. Remove the line or change where the Wording fits.");
    else if (!allowedLine(line, p)) add("not-in-fit", "The current selection does not allow this citation. Add it explicitly or remove the line.");
    if (line.section === "role-heading") {
      const current = headings.get(line.at.split(".")[1]!);
      if (!current || line.text !== current.heading + " (" + current.dates + ")" || digest(line.claims) !== digest(current.claims))
        add("role-heading", "Role title, employer or dates changed. Refresh the Role heading.");
      continue;
    }
    if (line.section === "role") {
      const role = line.at.split(".")[1];
      const approved = exactWording(line, p.wordings);
      const contextual = facts.filter(f => f.context.role.ids.length);
      if (!contextual.length || contextual.some(f => !f.context.role.ids.includes(role!) ||
        f.context.role.status === "ambiguous" && approved?.role !== role))
        add("role-heading", "The line needs evidence for this Role. Resolve ambiguous placement before use.");
    }
    if (line.section === "project-heading" || line.section === "project") {
      const project = draft.projects?.[Number(line.at.split(".")[1])];
      const name = project?.claims?.map(key => p.facts.get(key)).find(f => f?.kind === "project" && f.path === "name");
      if (!name || name.value !== project?.name) add("role-heading", "Cite the exact Project name for this heading.");
      else if (line.section === "project") {
        const approved = exactWording(line, p.wordings);
        const linked = facts.filter(f => f.context.project.ids.length || f.kind === "project");
        if (facts.some(f => f.context.role.ids.length) || !linked.length || linked.some(f =>
          f.kind === "project" ? f.citation.id !== name.citation.id :
            !f.context.project.ids.includes(name.citation.id) || f.context.project.status === "ambiguous" && approved?.project !== name.citation.id))
          add("role-heading", "The line needs evidence for this personal Project.");
      }
    }
    const numbers = new Set(facts.flatMap(f => numbersIn(String(f.value))));
    // Only the leading duration of this exact approved line is derived.
    const calculation = exactWording(line, p.wordings)?.calculation;
    const literal = calculation ? line.text.replace(/^(?:I bring )?(?:over |about )?\d+\+? years\b/i, "") : line.text;
    if (numbersIn(literal).some(n => !numbers.has(n))) add("number", "A number in this line has no exact support in its citations.");
    if (line.section === "header" && !matches(line, facts)) add("not-public", "Use the exact header field.");
  }
  if (draft.header[0]?.claims[0] !== "PERSON.name") issues.push({ at: "header.0", code: "no-claim", message: "Add the Person name first." });
  return issues;
}

export function modelLines(draft: CvDraft, p: Plan) {
  return allLines(draft).filter(line => {
    if (!line.claims.length || line.section === "role-heading" || line.section === "header") return false;
    const facts = line.claims.flatMap(key => p.facts.get(key) ?? []);
    if (facts.length !== line.claims.length) return false;
    if (exactWording(line, p.wordings)) return true;
    return !matches(line, facts) || facts.some(f => !!f.attribution);
  });
}

export function assertRevision(target: string, draft: CvDraft, body: { revision?: unknown; revisionToken?: unknown }, deps: DraftDeps) {
  if (body.revision !== draft.revision || body.revisionToken !== undefined && body.revisionToken !== revisionToken(draft, deps))
    throw new GapError("The Draft changed. Reload the current Revision.", 409);
}

export function revisionToken(draft: CvDraft, deps: DraftDeps) {
  return digest([locations(deps).root, draft]);
}

export function build(target: string, body: { skeleton?: unknown; relocation?: unknown; replace?: unknown; revision?: unknown },
  bank: Bank, deps: DraftDeps) {
  const source = draftSource(target, deps, bank, true);
  const saved = loadSaved(target, deps);
  if (saved && body.replace !== true) throw new GapError("This target already has a Draft. Replace it only to lose your edits.", 409);
  if (saved) assertRevision(target, saved, body, deps);
  const today = deps.today();
  const past = children(locations(deps).revisions(target)).filter(e => e.isDirectory() && /^\d+$/.test(e.name)).map(e => Number(e.name));
  const draft: CvDraft = {
    id: cvDraftId(target), job: source.job?.id ?? "", setup: source.setup?.id ?? "", fit: source.fit?.checked ?? "",
    ...(body.skeleton === true && !source.setup && { selection: "agent" }),
    ...(saved?.added && body.skeleton !== true && { added: saved.added }),
    revision: Math.max(saved?.revision ?? 0, ...past) + 1, created: saved?.created ?? today, edited: today,
    relocation: body.relocation === true, headline: source.setup?.headline ?? "", descriptor: source.setup?.descriptor ?? "",
    headlineCitations: source.setup?.headlineCitations.map(citationKey) ?? [], descriptorCitations: source.setup?.descriptorCitations.map(citationKey) ?? [],
    header: [], skills: [], education: [], languages: [], roles: [], summary: [],
  };
  const p = plan(target, draft, bank, deps);
  draft.header = [
    ...profile(p.facts, /^PERSON\.name$/),
    ...profile(p.facts, /^PERSON\.contacts\.[^.]+\.value$/),
    ...(draft.relocation ? [{ text: relocation, claims: [] }] : []),
  ];
  draft.education = profile(p.facts, /^PERSON\.(education\.[^.]+\.course|credentials\.[^.]+\.name)$/);
  draft.languages = profile(p.facts, /^PERSON\.languages\.[^.]+\.name$/);
  draft.roles = roles(bank, p.facts);
  if (draft.selection === "agent") return draft;
  if (source.setup && p.chosen.length !== source.setup.wordings.length)
    throw new GapError("A Setup Wording changed or lost its support. Review the Setup before drafting.", 409);
  const keys = [...fitKeys(source.fit)];
  const priority = [...keys, ...(draft.added ?? [])];
  const selected = source.setup ? p.chosen : p.wordings
    .filter(w => w.citations.every(c => p.allowed.has(citationKey(c))) && w.citations.some(c => priority.includes(citationKey(c))))
    .sort((a, b) => Math.min(...a.citations.map(c => priority.indexOf(citationKey(c))).filter(i => i >= 0)) -
      Math.min(...b.citations.map(c => priority.indexOf(citationKey(c))).filter(i => i >= 0)));
  const selectedCitations = new Set<string>();
  for (const w of selected) {
    const line = { text: w.text, claims: w.citations.map(citationKey) };
    const key = w.section + ":" + [...line.claims].sort().join(" ");
    if (!source.setup && selectedCitations.has(key)) continue;
    selectedCitations.add(key);
    if (w.section === "skills" || w.section === "summary") draft[w.section].push(line);
    else if (w.section === "experience") {
      const role = draft.roles.find(r => r.role === roleFor(w, p.facts));
      if (!role) throw new GapError("Choose a supported Role for " + w.id + " before drafting.", 409);
      role.bullets.push(line);
    } else {
      const name = w.project && p.facts.get(w.project + ".name");
      if (!w.project || !name || !p.allowed.has(w.project + ".name"))
        throw new GapError("Choose an available Project and include its name for " + w.id + " before drafting.", 409);
      const projects = draft.projects ??= [];
      let project = projects.find(p => p.claims?.includes(w.project + ".name"));
      if (!project) {
        project = { name: String(name.value), dates: "", claims: [w.project + ".name"], bullets: [] };
        projects.push(project);
      }
      project.bullets.push(line);
    }
  }
  return draft;
}

export function save(target: string, body: { revision?: unknown; revisionToken?: unknown; draft?: unknown }, bank: Bank, deps: DraftDeps) {
  const old = requireDraft(target, deps);
  assertRevision(target, old, body, deps);
  const result = editSchema.safeParse(body.draft);
  if (!result.success) throw new GapError("Invalid CV edit. Start with the current Draft edit view.", 400);
  const edit = result.data;
  const line = (l: DraftLine) => {
    const text = plainLine(l.text);
    if (!text) throw new GapError("Delete empty lines before saving.", 400);
    for (const claim of l.claims) keyCitation(claim);
    return { text, claims: [...new Set(l.claims)] };
  };
  const next: CvDraft = { ...old, revision: old.revision + 1, edited: deps.today() };
  for (const section of LINE_SECTIONS) next[section] = edit[section].map(line);
  for (const section of ["headline", "descriptor"] as const) {
    if (edit[section] !== undefined) next[section] = plainLine(edit[section], 160);
    const key = `${section}Citations` as const;
    if (edit[key] !== undefined) next[key] = edit[key].map(c => citationKey(keyCitation(c)));
  }
  const p = plan(target, next, bank, deps);
  const currentRoles = new Map(roles(bank, p.facts).map(role => [role.role, role]));
  next.roles = old.roles.map(r => ({ ...(currentRoles.get(r.role) ?? r),
    bullets: (edit.roles[r.role] ?? []).map(line) }));
  if (Object.keys(edit.roles).some(id => !next.roles.some(r => r.role === id)))
    throw new GapError("The edit names a Role outside the Draft.", 400);
  if (edit.condensed) next.condensed = [...new Set(edit.condensed)];
  const condensed = condensedProblem(next);
  if (condensed) throw new GapError(condensed, 400);
  if (edit.projects) next.projects = edit.projects.map(p => ({ name: plainLine(p.name, 80), dates: plainLine(p.dates, 80),
    claims: p.claims?.map(c => citationKey(keyCitation(c))), bullets: p.bullets.map(line) }));
  const kept = new Set(allLines(old).flatMap(l => l.claims));
  // An edit retains a selected line's placement and evidence. Consume each origin once.
  const origin = (draft: CvDraft, l: Line) => {
    const placement = l.at.split(".")[1];
    const parent = l.section === "project" ? draft.projects?.[Number(placement)]?.claims : placement;
    return digest([l.section, parent, [...l.claims].sort()]);
  };
  const existing = allLines(old).map(l => origin(old, l));
  for (const l of allLines(next)) {
    const added = l.claims.filter(c => !kept.has(c));
    if (!added.every(c => p.facts.has(c)) || !allowedLine({ ...l, claims: added }, p))
      throw new GapError("The edit adds a citation outside the permitted selection. Add it explicitly first.", 400);
    if (old.selection === "agent" && (l.section === "role" || l.section === "project")) {
      const prior = existing.indexOf(origin(next, l));
      if (prior >= 0) existing.splice(prior, 1);
      else if (!exactWording(l, p.wordings))
        throw new GapError("New experience selections use approved Wordings. Preview and approve new text separately.", 409);
    }
  }
  write(locations(deps).draft(target), next, { previous: old });
  return next;
}

export function requireDraft(target: string, deps: DraftDeps) {
  const draft = loadSaved(target, deps);
  if (!draft) throw new GapError("This target has no Draft yet.", 404);
  return draft;
}

export function changeCitation(target: string, key: unknown, body: { revision?: unknown; revisionToken?: unknown },
  adding: boolean, bank: Bank, deps: DraftDeps) {
  if (typeof key !== "string") throw new GapError("Give an evidence citation.", 400);
  keyCitation(key);
  const draft = requireDraft(target, deps);
  assertRevision(target, draft, body, deps);
  if (draft.selection === "agent") throw new GapError("Agent selection already covers the whole bank.", 400);
  const p = plan(target, draft, bank, deps);
  if (adding && (!p.facts.has(key) || !p.wordings.some(w => w.citations.some(c => citationKey(c) === key)) && !p.summary.has(key)))
    throw new GapError("Choose evidence backed by a current Wording or context field.", 400);
  const added = new Set(draft.added ?? []);
  adding ? added.add(key) : added.delete(key);
  const next: CvDraft = { ...draft, added: [...added], revision: draft.revision + 1, edited: deps.today() };
  write(locations(deps).draft(target), next, { previous: draft });
  return next;
}

export function viewBase(target: string, draft: CvDraft, bank: Bank, deps: DraftDeps) {
  const p = plan(target, draft, bank, deps);
  const lines = allLines(draft);
  const used = new Set(lines.flatMap(l => l.claims));
  const kept = new Set(lines.flatMap(l => notAllowed(l, p)));
  const claims: Record<string, DraftClaim> = {};
  const addable: DraftView["addable"] = [];
  for (const [id, fact] of p.facts) {
    const wordings = p.wordings.filter(w => w.citations.some(c => citationKey(c) === id));
    const allowed = p.allowed.has(id);
    const summary = p.summary.has(id);
    // Facts the Summary may use still have to be added before another line can cite them.
    if (!allowed && !kept.has(id) && wordings.length) addable.push({ id, text: String(fact.value) });
    if (!allowed && !used.has(id) && !summary) continue;
    claims[id] = { id, citation: fact.citation, text: String(fact.value), allowed, wordings: wordings.map(w => w.text),
      approved: !!wordings.length, ...(summary && { summary: true }),
      ...(draft.added?.includes(id) && { added: true }), ...(!allowed && kept.has(id) && { kept: true }) };
  }
  for (const id of used) if (!claims[id]) claims[id] = { id, text: "", wordings: [], approved: false, allowed: false, missing: true };
  const issues: DraftIssue[] = check(draft, p, bank).map(f => ({ ...f, code: f.code === "not-in-fit" ? "not-in-fit" : "not-allowed", level: "warning" }));
  const availableWordings = p.wordings.map(w => ({ id: w.id, text: w.text, claims: w.citations.map(citationKey),
    section: w.section, role: roleFor(w, p.facts), project: w.project }));
  return {
    draft, issues, claims, revisionToken: revisionToken(draft, deps), title: p.source.title, fitChecked: p.source.fit?.checked ?? "",
    ...(draft.condensed?.length && { earlier: earlierRolesText(draft) }),
    unused: draft.selection === "agent" ? [] : [...p.allowed].filter(k => !used.has(k) && claims[k]),
    addable, availableWordings,
  } satisfies Omit<DraftView, "versions">;
}

export function ensureSameDraft(target: string, before: CvDraft | undefined, deps: DraftDeps) {
  if (digest(loadSaved(target, deps)) !== digest(before)) throw new GapError("The Draft changed. Retry.", 409);
  // A bank that was moved or broken meanwhile stops the save here.
  deps.readBank();
}
