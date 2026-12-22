import { useCallback, useEffect, useState } from "react";
import { Badge, Button, EmptyState, Message, Page, Section } from "@career/ui";
import type { v3, CvReview, DraftIssue, DraftLine, DraftProject } from "@career/core";
import type { CvTemplate, DraftClaim, DraftEdit, DraftView, JobView, SetupsResponse, TemplatesResponse, VersionSummary } from "../view.ts";
import { api, CV_BASE } from "./api.ts";

/**
 * The CV draft of a saved job at /cv/<JOB-id>/draft (roadmap 1.4). Every line
 * shows the Claims it cites; you edit the text, reorder, delete, cite another
 * allowed Claim, or add a line from a Claim no line uses yet. Saving checks
 * the Claims against the job's fit; then the review (roadmap 1.5) runs: the
 * code check and the faithfulness judge, whose findings show on their lines.
 * Approve (roadmap 1.7) keeps a copy of a reviewed revision; export (roadmap
 * 1.6) renders an approved revision to DOCX and PDF with a template; mark sent
 * keeps the files that went out. A generic CV (/cv/<SETUP-id>/draft) works the
 * same way, from its setup's Claims instead of a job's fit.
 *
 * "Claims beyond the fit" lets you add an approved bank Claim the fit left out
 * to this CV on purpose (stored in the draft, not the fit), and keep a Claim
 * the draft already cites that a new fit no longer picks.
 */

/** The API path of a job's or a generic setup's CV. */
export function cvApiBase(id: string): string {
  return id.startsWith("SETUP-") ? `/setups/${id}` : `/jobs/${id}`;
}

type LineKey = "header" | "summary" | "skills" | "education" | "languages";
const LINE_SECTIONS: { key: LineKey; title: string }[] = [
  { key: "header", title: "Header" },
  { key: "summary", title: "Professional Summary" },
  { key: "skills", title: "Skills" },
];
const TAIL_SECTIONS: { key: LineKey; title: string }[] = [
  { key: "education", title: "Education" },
  { key: "languages", title: "Languages" },
];

/** Where a line sits, as the server's issues name it: `summary.0`, `role.ROLE-X.2`, `project.0.1`. */
type Where = { key: LineKey } | { role: string } | { project: number };
const atOf = (w: Where, i: number) => ("key" in w ? `${w.key}.${i}` : "role" in w ? `role.${w.role}.${i}` : `project.${w.project}.${i}`);

export function toEdit(view: DraftView): DraftEdit {
  const d = structuredClone(view.draft);
  return {
    headline: d.headline,
    descriptor: d.descriptor,
    ...(view.v3 && { headlineCitations: d.headlineCitations ?? [], descriptorCitations: d.descriptorCitations ?? [] }),
    header: d.header,
    summary: d.summary,
    skills: d.skills,
    education: d.education,
    languages: d.languages,
    roles: Object.fromEntries(d.roles.map((r) => [r.role, r.bullets])),
    projects: d.projects ?? [],
    condensed: d.condensed ?? [],
  };
}

function citedIn(edit: DraftEdit): Set<string> {
  const lines = [
    ...edit.header,
    ...edit.summary,
    ...edit.skills,
    ...edit.education,
    ...edit.languages,
    ...Object.values(edit.roles).flat(),
    ...(edit.projects ?? []).flatMap((p) => p.bullets),
  ];
  return new Set(lines.flatMap((l) => l.claims));
}

const ISSUE_TONE: Record<DraftIssue["level"], "bad" | "warn" | "info"> = { error: "bad", warning: "warn", note: "info" };

/** What a line shows under it: the draft's own checks and the current review's findings. */
type Shown = { key: string; level: DraftIssue["level"]; message: string };

/** The review's findings, when it checked the revision on screen. */
export function reviewFindings(view: DraftView): (Shown & { at: string })[] {
  const r = view.review;
  if (!r || r.revision !== view.draft.revision) return [];
  return [
    ...r.code.map((f, i) => ({ at: f.at, key: `code-${i}`, level: "error" as const, message: `Review: ${f.message}` })),
    ...r.judge.map((f, i) => ({ at: f.at, key: `judge-${i}`, level: "error" as const, message: `Review: says more than its Claims. ${f.reason}` })),
  ];
}

function shownAt(view: DraftView, at: string): Shown[] {
  return [
    ...view.issues.filter((x) => x.at === at).map((x) => ({ key: x.code, level: x.level, message: x.message })),
    ...reviewFindings(view).filter((x) => x.at === at),
  ];
}

function ClaimChip({ claim, id, onRemove, inSummary }: { claim?: DraftClaim; id: string; onRemove?: () => void; inSummary?: boolean }) {
  const title = claim?.missing ? "Not an eligible Claim in the bank now" : claim?.wordings.join("\n") || claim?.text;
  return (
    <span className="cv-chip" title={title}>
      <code>{id}</code>
      {claim?.citation && claim.approved && <Badge tone="good">Approved Wording</Badge>}
      {claim && !claim.citation && !claim.approved && !claim.missing && <Badge tone="warn">not approved</Badge>}
      {claim?.added && <Badge tone="info">added</Badge>}
      {/* A Summary line may cite any approved, CV-eligible Claim, whatever the fit picks. */}
      {claim?.kept ? (
        <Badge tone="warn">not in fit</Badge>
      ) : (
        claim && (claim.missing || (!claim.allowed && !(inSummary && claim.summary))) && <Badge tone="bad">not allowed</Badge>
      )}
      {onRemove && (
        <button type="button" className="cv-chip-x" onClick={onRemove} aria-label={`Stop citing ${id}`}>
          ×
        </button>
      )}
    </span>
  );
}

function ClaimPicker({ ids, claims, label, onPick }: { ids: string[]; claims: Record<string, DraftClaim>; label: string; onPick: (id: string) => void }) {
  if (!ids.length) return null;
  return (
    <select
      className="cv-select cv-select--sm"
      value=""
      aria-label={label}
      onChange={(e) => {
        if (e.target.value) onPick(e.target.value);
      }}
    >
      <option value="">{label}</option>
      {ids.map((id) => (
        <option key={id} value={id}>
          {id}: {claims[id]?.text.slice(0, 90)}
        </option>
      ))}
    </select>
  );
}

function LineEditor(props: {
  line: DraftLine;
  claims: Record<string, DraftClaim>;
  issues: Shown[];
  citable: string[];
  inSummary?: boolean;
  first: boolean;
  last: boolean;
  onChange: (line: DraftLine) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const { line, claims, issues, onChange } = props;
  // The Claim list is long: shown only when asked for, so each line stays light.
  const [citing, setCiting] = useState(false);
  const wordings = line.claims.some(id => claims[id]?.citation) ? [] :
    [...new Set(line.claims.flatMap((id) => claims[id]?.wordings ?? []))].filter((w) => w !== line.text);
  return (
    <li className="cv-line">
      <div className="cv-line-row">
        <textarea
          className="cv-line-text"
          value={line.text}
          rows={Math.max(1, Math.ceil(line.text.length / 90))}
          onChange={(e) => onChange({ ...line, text: e.target.value.replace(/\n/g, " ") })}
          aria-label="Line text"
        />
        <div className="cv-line-tools">
          <Button size="sm" variant="ghost" onClick={() => props.onMove(-1)} disabled={props.first} aria-label="Move up">
            ↑
          </Button>
          <Button size="sm" variant="ghost" onClick={() => props.onMove(1)} disabled={props.last} aria-label="Move down">
            ↓
          </Button>
          <Button size="sm" variant="ghost" onClick={props.onDelete} aria-label="Delete line">
            ✕
          </Button>
        </div>
      </div>
      <div className="cv-line-meta">
        {line.claims.length ? (
          line.claims.map((id) => (
            <ClaimChip
              key={id}
              id={id}
              claim={claims[id]}
              inSummary={props.inSummary}
              onRemove={() => onChange({ ...line, claims: line.claims.filter((c) => c !== id) })}
            />
          ))
        ) : (
          <span className="cv-muted">Cites no Claim</span>
        )}
        {citing ? (
          <ClaimPicker
            ids={props.citable}
            claims={claims}
            label="Cite another Claim…"
            onPick={(id) => {
              onChange({ ...line, claims: [...line.claims, id] });
              setCiting(false);
            }}
          />
        ) : (
          props.citable.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setCiting(true)}>
              + Claim
            </Button>
          )
        )}
        {wordings.length > 0 && (
          <select className="cv-select cv-select--sm" value="" aria-label="Use an approved wording" onChange={(e) => e.target.value && onChange({ ...line, text: e.target.value })}>
            <option value="">Use an approved wording…</option>
            {wordings.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        )}
      </div>
      {issues.map((i) => (
        <div key={i.key} className={`cv-issue cv-issue--${ISSUE_TONE[i.level]}`}>
          {i.message}
        </div>
      ))}
    </li>
  );
}

function LinesEditor(props: {
  lines: DraftLine[];
  where: Where;
  view: DraftView;
  dirty: boolean;
  unused: string[];
  citable: string[];
  onChange: (lines: DraftLine[]) => void;
}) {
  const { lines, where, view, onChange } = props;
  const set = (i: number, line: DraftLine) => onChange(lines.map((l, j) => (j === i ? line : l)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...lines];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  return (
    <>
      {lines.length > 0 && (
        <ol className="cv-lines">
          {lines.map((line, i) => (
            <LineEditor
              key={i}
              line={line}
              claims={view.claims}
              // Issues name saved positions: shown until you change something.
              issues={props.dirty ? [] : shownAt(view, atOf(where, i))}
              citable={props.citable.filter((id) => !line.claims.includes(id))}
              inSummary={"key" in where && where.key === "summary"}
              first={i === 0}
              last={i === lines.length - 1}
              onChange={(l) => set(i, l)}
              onMove={(by) => move(i, by)}
              onDelete={() => onChange(lines.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
      )}
      <ClaimPicker
        ids={props.unused}
        claims={view.claims}
        label="Add a line from an unused Claim…"
        onPick={(id) => onChange([...lines, { text: view.claims[id]?.text ?? id, claims: [id] }])}
      />
    </>
  );
}

export function DraftEditor({ view, edit, dirty, onChange }: { view: DraftView; edit: DraftEdit; dirty: boolean; onChange: (edit: DraftEdit) => void }) {
  const cited = citedIn(edit);
  // Role headings aren't edited here, but their Claims are cited.
  for (const r of view.draft.roles) for (const id of r.claims) cited.add(id);
  const allowed = Object.values(view.claims).filter((c) => c.allowed).map((c) => c.id);
  const unused = allowed.filter((id) => !cited.has(id));
  const common = { view, dirty, unused, citable: allowed };
  const condensed = edit.condensed ?? [];
  const projects = edit.projects ?? [];
  const setProject = (n: number, p: DraftProject) => onChange({ ...edit, projects: projects.map((x, i) => (i === n ? p : x)) });
  const citeFields = (ids: string[], set: (ids: string[]) => void, label: string, pool: string[]) => (
    <div className="cv-line-meta">
      {ids.map(id => <ClaimChip key={id} id={id} claim={view.claims[id]} inSummary onRemove={() => set(ids.filter(c => c !== id))} />)}
      <ClaimPicker ids={pool.filter(id => !ids.includes(id))} claims={view.claims} label={label} onPick={id => set([...ids, id])} />
    </div>
  );
  const wordingPicker = (section: string, set: (line: DraftLine) => void, role?: string) => {
    const wordings = view.availableWordings?.filter(w => w.section === section && (!role || w.role === role) &&
      w.claims.every(key => view.claims[key]?.allowed || section === "summary" && view.claims[key]?.summary));
    if (!wordings?.length) return null;
    return <select className="cv-select cv-select--sm" aria-label="Add approved Wording" value="" onChange={e => {
      const selected = wordings.find(w => w.id === e.target.value);
      if (selected) set({ text: selected.text, claims: selected.claims });
    }}>
      <option value="">Add an approved Wording</option>
      {wordings.map(w => <option key={w.id} value={w.id}>{w.text}</option>)}
    </select>;
  };
  const issuesAt = (at: string) =>
    dirty
      ? null
      : shownAt(view, at).map((i) => (
          <div key={i.key} className={`cv-issue cv-issue--${ISSUE_TONE[i.level]}`}>
            {i.message}
          </div>
        ));
  const lines = (s: { key: LineKey; title: string }) => (
    <Section key={s.key} title={s.title}>
      <LinesEditor
        {...common}
        citable={s.key === "summary" ? [...new Set([...allowed, ...Object.values(view.claims).filter((c) => c.summary).map((c) => c.id)])] : allowed}
        lines={edit[s.key]}
        where={{ key: s.key }}
        onChange={(l) => onChange({ ...edit, [s.key]: l })}
      />
      {view.v3 && (s.key === "skills" || s.key === "summary") &&
        wordingPicker(s.key, l => onChange({ ...edit, [s.key]: [...edit[s.key], l] }))}
    </Section>
  );
  return (
    <>
      <Section title="Headline">
        {!view.v3 && <p className="cv-muted">
          The two lines under your name. They say how you position yourself, so they cite no Claim; the review doesn't check them. For a job CV the
          summary writer proposes them with the Summary.
        </p>}
        <div className="cv-intake-row">
          <label>
            <span>Headline</span>
            <input value={edit.headline ?? ""} onChange={(e) => onChange({ ...edit, headline: e.target.value })} placeholder="Staff Unity Engineer" />
          </label>
          <label>
            <span>Descriptor</span>
            <input value={edit.descriptor ?? ""} onChange={(e) => onChange({ ...edit, descriptor: e.target.value })} placeholder="Unity/C# · Performance · Technical Leadership" />
          </label>
        </div>
        {view.v3 && (["headline", "descriptor"] as const).map(section => {
          const field = `${section}Citations` as const;
          return <div key={section}>
            {citeFields(edit[field] ?? [], ids => onChange({ ...edit, [field]: ids }), "Cite evidence for " + section,
              Object.values(view.claims).filter(c => c.summary).map(c => c.id))}
            {issuesAt(section)}
          </div>;
        })}
      </Section>
      {LINE_SECTIONS.map(lines)}
      <Section title="Professional Experience">
        <p className="cv-muted">
          Tick the oldest heading-only roles to print them as one "Earlier roles" line (titles, companies, years) instead of a heading each.
        </p>
        {view.draft.roles.map((r) => {
          const lines = edit.roles[r.role] ?? [];
          const merged = condensed.includes(r.role);
          return (
            <div key={r.role} className="cv-role">
              <h3>{r.heading}</h3>
              <div className="cv-line-meta">
                <span className="cv-muted">{r.dates}</span>
                {r.claims.map((id) => (
                  <ClaimChip key={id} id={id} claim={view.claims[id]} />
                ))}
                {(merged || !lines.length) && (
                  <label className="cv-check">
                    <input
                      type="checkbox"
                      checked={merged}
                      onChange={(e) =>
                        onChange({
                          ...edit,
                          condensed: e.target.checked
                            ? view.draft.roles.map((x) => x.role).filter((id) => id === r.role || condensed.includes(id))
                            : condensed.filter((id) => id !== r.role),
                        })
                      }
                    />{" "}
                    In "Earlier roles"
                  </label>
                )}
              </div>
              {issuesAt(`role.${r.role}`)}
              {!merged && <LinesEditor {...common} lines={lines} where={{ role: r.role }} onChange={(l) => onChange({ ...edit, roles: { ...edit.roles, [r.role]: l } })} />}
              {!merged && view.v3 && wordingPicker("experience", l => onChange({ ...edit, roles: { ...edit.roles, [r.role]: [...lines, l] } }), r.role)}
            </div>
          );
        })}
        {view.earlier && !dirty && (
          <p className="cv-earlier">
            <strong>Earlier roles:</strong> {view.earlier}
          </p>
        )}
      </Section>
      <Section title="Projects">
        <p className="cv-muted">
          Personal projects: lines that cite Claims with no Role, under a name and optional dates. The review checks the name and dates against the Claims the lines
          cite, so a year needs a Claim that states it.
        </p>
        {projects.map((p, n) => (
          <div key={n} className="cv-role">
            <div className="cv-project-row">
              <label>
                <span>Project name</span>
                <input value={p.name} onChange={(e) => setProject(n, { ...p, name: e.target.value })} placeholder="Career tool" />
              </label>
              <label>
                <span>Dates (optional)</span>
                <input value={p.dates} onChange={(e) => setProject(n, { ...p, dates: e.target.value })} placeholder="2025–Present" />
              </label>
              <Button size="sm" variant="ghost" onClick={() => onChange({ ...edit, projects: projects.filter((_, i) => i !== n) })} aria-label="Delete project">
                ✕
              </Button>
            </div>
            {issuesAt(`project.${n}`)}
            {view.v3 && citeFields(p.claims ?? [], claims => setProject(n, { ...p, claims }), "Cite the project name or date", allowed)}
            <LinesEditor {...common} lines={p.bullets} where={{ project: n }} onChange={(l) => setProject(n, { ...p, bullets: l })} />
          </div>
        ))}
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...edit, projects: [...projects, { name: "", dates: "", bullets: [] }] })}>
          + Project
        </Button>
      </Section>
      {TAIL_SECTIONS.map(lines)}
    </>
  );
}

/**
 * Claims beyond the job's fit: the ones you added to this CV on purpose, the
 * ones the draft cites that the latest fit left out, and a picker to add an
 * approved bank Claim. Each click is your decision; it makes a new revision.
 */
export function ExtraClaims(props: {
  view: DraftView;
  disabled: boolean;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const { view, disabled } = props;
  const added = view.draft.added ?? [];
  const kept = Object.values(view.claims).filter((c) => c.kept).map((c) => c.id);
  const generic = !!view.draft.setup;
  const [pick, setPick] = useState("");
  return (
    <Section title={generic ? "Claims beyond the setup" : "Claims beyond the fit"}>
      <p className="cv-muted">
        {generic ? "The setup" : "The fit"} picks the Claims this CV may cite. Add an approved bank Claim it left out to this CV only; the{" "}
        {generic ? "setup" : "fit"} file does not change, and a new fit check keeps it.
      </p>
      {kept.length > 0 && (
        <Message tone="warn">
          The latest fit no longer picks {kept.join(", ")}, but this draft cites {kept.length === 1 ? "it" : "them"}. Saving keeps{" "}
          {kept.length === 1 ? "it" : "them"}; the review flags {kept.length === 1 ? "it" : "them"} until you keep {kept.length === 1 ? "it" : "them"} here or
          delete the lines.
        </Message>
      )}
      <ul className="cv-lines">
        {kept.map((id) => (
          <li key={`kept-${id}`} className="cv-line-meta">
            <ClaimChip id={id} claim={view.claims[id]} />
            <span className="cv-muted">{view.claims[id]?.text}</span>
            <Button size="sm" onClick={() => props.onAdd(id)} disabled={disabled}>
              Keep in this CV
            </Button>
          </li>
        ))}
        {added.map((id) => (
          <li key={`added-${id}`} className="cv-line-meta">
            <ClaimChip id={id} claim={view.claims[id]} />
            <span className="cv-muted">{view.claims[id]?.text}</span>
            <Button size="sm" variant="ghost" onClick={() => props.onRemove(id)} disabled={disabled}>
              Take back
            </Button>
          </li>
        ))}
      </ul>
      {view.addable.length > 0 && (
        <div className="cv-line-meta">
          <select className="cv-select cv-select--sm" value={pick} aria-label="A bank Claim to add" onChange={(e) => setPick(e.target.value)} disabled={disabled}>
            <option value="">Add an approved bank Claim to this CV…</option>
            {view.addable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}: {c.text.slice(0, 90)}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            onClick={() => {
              props.onAdd(pick);
              setPick("");
            }}
            disabled={disabled || !pick}
          >
            Add to this CV
          </Button>
        </div>
      )}
      {disabled && <p className="cv-muted">Save or discard your changes first.</p>}
    </Section>
  );
}

function IssueSummary({ issues }: { issues: DraftIssue[] }) {
  const count = (level: DraftIssue["level"]) => issues.filter((i) => i.level === level).length;
  return (
    <p className="cv-muted">
      {count("error")} refused, {count("warning")} warnings, {count("note")} lines in your own wording (the review checks them).
    </p>
  );
}

/** The approved copy of the revision on screen, if any. */
export function currentVersion(view: DraftView): VersionSummary | undefined {
  return view.versions.find((v) => v.revision === view.draft.revision);
}

export function ReviewStatus(props: {
  view: DraftView;
  reviewing: boolean;
  /** Judge flags you ticked to approve over, by line. */
  accepted?: string[];
  onAccept?: (at: string, on: boolean) => void;
}) {
  const { view, reviewing } = props;
  const r: CvReview | undefined = view.review;
  const approved = currentVersion(view);
  if (reviewing) return <Message>Reviewing revision {view.draft.revision}: the code check, then the faithfulness judge reads each line in your own words (about a minute)…</Message>;
  if (!r) return <Message tone="warn">{view.reviewStale ? "Evidence or citation eligibility changed. Review again." : "Not reviewed yet."}</Message>;
  if (r.revision !== view.draft.revision) return <Message tone="warn">The review is out of date: it checked revision {r.revision}. Review again.</Message>;
  const where = (at: string) => {
    const role = at.match(/^role\.([A-Z0-9-]+)(?:\.(\d+))?$/);
    if (role) {
      const heading = view.draft.roles.find((x) => x.role === role[1])?.heading ?? role[1];
      return role[2] === undefined ? heading : `${heading}, bullet ${Number(role[2]) + 1}`;
    }
    const project = at.match(/^project\.(\d+)(?:\.(\d+))?$/);
    if (project) {
      const name = view.draft.projects?.[Number(project[1])]?.name ?? `Project ${Number(project[1]) + 1}`;
      return project[2] === undefined ? name : `${name}, line ${Number(project[2]) + 1}`;
    }
    const [key = "", i = "0"] = at.split(".");
    const title = [...LINE_SECTIONS, ...TAIL_SECTIONS].find((x) => x.key === key)?.title ?? key;
    return `${title}, line ${Number(i) + 1}`;
  };
  if (r.result === "clean")
    return (
      <Message tone="good">
        Review clean ({r.checked}): every line cites Claims this CV may print, headings, dates and numbers match, and the judge found nothing added in {r.judged} lines in your own words.
      </Message>
    );
  const accepted = approved ? approved.accepted.map((f) => f.at) : (props.accepted ?? []);
  return (
    <Message tone={r.code.length || r.judge.some((f) => !accepted.includes(f.at)) ? "bad" : "warn"}>
      Review found {r.code.length + r.judge.length} {r.code.length + r.judge.length === 1 ? "problem" : "problems"} ({r.checked}). Fix them, save, and the review runs again
      {!r.code.length && !approved && <>; or tick a judge flag you disagree with to approve over it</>}:
      <ul className="cv-review-list">
        {r.code.map((f, i) => (
          <li key={`c${i}`}>
            <strong>{where(f.at)}</strong>: {f.message}
          </li>
        ))}
        {r.judge.map((f, i) => (
          <li key={`j${i}`}>
            <strong>{where(f.at)}</strong>: "{f.text}" says more than its Claims. {f.reason}
            {!r.code.length && (
              <label className="cv-check">
                <input
                  type="checkbox"
                  checked={accepted.includes(f.at)}
                  disabled={!!approved || !props.onAccept}
                  onChange={(e) => props.onAccept?.(f.at, e.target.checked)}
                />{" "}
                {approved ? "You approved over this flag" : "I disagree: approve over this flag"}
              </label>
            )}
          </li>
        ))}
      </ul>
    </Message>
  );
}

/** Whether the revision on screen can be approved, with the judge flags ticked. */
export function canApprove(view: DraftView, accepted: string[]): boolean {
  const r = view.review;
  if (!r || r.revision !== view.draft.revision || currentVersion(view)) return false;
  return !r.code.length && r.judge.every((f) => accepted.includes(f.at)) && !view.issues.some((i) => i.level === "error");
}

/** Approved, exported and sent state of the revision on screen. */
export function ApprovalStatus({ view }: { view: DraftView }) {
  const v = currentVersion(view);
  if (!v) return <p className="cv-muted">Revision {view.draft.revision} isn't approved yet. Approve needs its review; export renders only an approved revision.</p>;
  const flags = v.accepted.length ? `, over ${v.accepted.length} judge ${v.accepted.length === 1 ? "flag" : "flags"} you disagreed with` : "";
  return (
    <Message tone="good">
      Approved revision {v.revision} on {v.approved}
      {flags}.{v.sent && <> Marked sent on {v.sent}{v.application ? ` (PDF copied to applications/${v.application})` : ""}.</>}
    </Message>
  );
}

/** Every approved revision, newest first, with the files of the ones you sent. */
export function Versions({ view }: { view: DraftView }) {
  return <RevisionList target={draftTargetOf(view)} versions={view.versions} />;
}

function RevisionList({ target, versions, onSent }: { target: string; versions: VersionSummary[]; onSent?: (revision: number, generation: "v2" | "v3") => void }) {
  if (!versions.length) return null;
  const base = `/api/cv${cvApiBase(target)}/versions`;
  return (
    <Section title="Versions">
      <ol className="cv-lines">
        {versions.map((v) => v.damaged ? <li key={v.id}>Revision {v.revision} · v3 · damaged</li> : (
          <li key={v.id + (v.legacy ? "-legacy" : "")} className="cv-line">
            <strong>Revision {v.revision}</strong> · approved {v.approved}
            {v.legacy && <> · v2</>}
            {v.v3 && <> · <a href={`${base}/${v.revision}`}>Evidence record</a></>}
            {v.accepted.length > 0 && <> · over {v.accepted.length} judge {v.accepted.length === 1 ? "flag" : "flags"}</>}
            {v.sent || v.exported ? (
              <>
                {" "}
                · {v.sent ? "sent " + v.sent : "exported"}
                {v.application && <> to applications/{v.application}</>} · <a href={`${base}/${v.revision}/pdf${v.v3 ? "?format=v3" : v.legacy ? "?legacy=1" : ""}`}>PDF</a> ·{" "}
                <a href={`${base}/${v.revision}/docx${v.v3 ? "?format=v3" : v.legacy ? "?legacy=1" : ""}`}>DOCX</a>
                {!v.sent && onSent && <Button size="sm" onClick={() => onSent(v.revision, v.legacy ? "v2" : "v3")}>Mark Revision {v.revision} sent</Button>}
              </>
            ) : (
              <span className="cv-muted"> · not sent</span>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function draftTargetOf(view: DraftView): string {
  return view.draft.setup || view.draft.job;
}

/** Mark the approved, exported revision sent; optionally copy its PDF to an application folder. */
function SendPanel(props: { view: DraftView; applications: string[]; guess: string; busy: boolean; onSend: (application: string) => void }) {
  const { view } = props;
  const v = currentVersion(view);
  const [application, setApplication] = useState(props.guess);
  useEffect(() => setApplication(props.guess), [props.guess]);
  if (!v || v.sent || view.export?.revision !== view.draft.revision) return null;
  return (
    <div className="ck-row">
      <select className="cv-select cv-select--sm" aria-label="Application folder" value={application} onChange={(e) => setApplication(e.target.value)}>
        <option value="">Don't copy it to an application folder</option>
        {props.applications.map((a) => (
          <option key={a} value={a}>
            Copy the PDF to applications/{a}
          </option>
        ))}
      </select>
      <Button variant="primary" onClick={() => props.onSend(application)} disabled={props.busy}>
        Mark sent
      </Button>
    </div>
  );
}

/** applications/<slug> for a company name, as Career Tracker names its folders. */
export function applicationSlug(company: string | undefined): string {
  return (company ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The latest export and its downloads; out of date once the draft is saved again. */
export function ExportStatus({ view, exporting, templates }: { view: DraftView; exporting: boolean; templates: CvTemplate[] }) {
  const e = view.export;
  if (exporting) return <Message>Exporting revision {view.draft.revision} to DOCX and PDF (the PDF takes a few seconds)…</Message>;
  if (!e) return <p className="cv-muted">Not exported yet. Export renders the saved draft to DOCX and PDF in cvs/.</p>;
  const files = `/api/cv${cvApiBase(draftTargetOf(view))}/export`;
  const template = templates.find((t) => t.id === e.template)?.name ?? e.template;
  const current = e.revision === view.draft.revision;
  const reviewed = !!currentVersion(view);
  return (
    <Message tone={current ? "good" : "warn"}>
      {current ? `Exported revision ${e.revision}` : `The export is of revision ${e.revision}; export again for revision ${view.draft.revision}`} ({e.exported}, {template}
      ): <a href={`${files}/docx`}>DOCX</a> · <a href={`${files}/pdf`}>PDF</a>
      {current && !reviewed && <> · not approved</>}
    </Message>
  );
}

export function DraftPage({ id }: { id: string }) {
  const base = cvApiBase(id);
  const generic = id.startsWith("SETUP-");
  const [job, setJob] = useState<JobView>();
  const [setupTitle, setSetupTitle] = useState<string>();
  const [accepted, setAccepted] = useState<string[]>([]);
  const [applications, setApplications] = useState<string[]>([]);
  const [view, setView] = useState<DraftView | null>();
  const [edit, setEdit] = useState<DraftEdit>();
  const [dirty, setDirty] = useState(false);
  const [relocation, setRelocation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [reviewing, setReviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [templates, setTemplates] = useState<TemplatesResponse>();
  const [template, setTemplate] = useState<string>();
  const [history, setHistory] = useState<VersionSummary[]>([]);

  const show = useCallback((v: DraftView) => {
    setView(v);
    setEdit(toEdit(v));
    setDirty(false);
    setAccepted([]);
  }, []);

  useEffect(() => {
    if (generic)
      api<SetupsResponse>("/setups").then(
        (r) => setSetupTitle(r.setups.find((s) => s.id === id)?.title ?? id),
        (e: Error) => setError(e.message),
      );
    else api<JobView>(`/jobs/${id}`).then(setJob, (e: Error) => setError(e.message));
    api<DraftView>(`${base}/draft`).then(show, () => setView(null));
    api<TemplatesResponse>("/templates").then(setTemplates, (e: Error) => setError(`CV templates: ${e.message}`));
    api<{ applications: string[] }>("/applications").then((r) => setApplications(r.applications), () => {});
  }, [id, base, generic, show]);
  useEffect(() => {
    api<{ versions: VersionSummary[] }>(`${base}/versions`).then(r => setHistory(r.versions), () => {});
  }, [base, view?.versions, view?.export]);

  const selectedTemplate = template ?? view?.versions.find(v => v.revision === view.draft.revision)?.template ?? view?.export?.template ?? templates?.default;
  const change = (current: DraftView) => ({ revision: current.draft.revision, revisionToken: current.revisionToken });
  const lifecycle = (step: "approve" | "sent", extra: Record<string, unknown>) => {
    if (!view) return;
    setBusy(true);
    setError(undefined);
    api<DraftView>(`${base}/${step}`, { method: "POST", body: JSON.stringify({ ...change(view), ...extra }) })
      .then((v) => setView((old) => (old && old.draft.revision === v.draft.revision ? { ...old, versions: v.versions, export: v.export } : old)), (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  const exportCv = () => {
    if (!view) return;
    setExporting(true);
    setError(undefined);
    const body = JSON.stringify({ ...change(view), template: selectedTemplate });
    api<DraftView>(`${base}/export`, { method: "POST", body })
      .then(
        (v) => setView((old) => (old && old.draft.revision === v.draft.revision ? { ...old, export: v.export } : old)),
        (e: Error) => setError(e.message),
      )
      .finally(() => setExporting(false));
  };

  const review = (current?: DraftView) => {
    setReviewing(true);
    setError(undefined);
    api<DraftView>(`${base}/review`, { method: "POST", body: JSON.stringify(current?.v3 ? change(current) : {}) })
      .then(
        (v) =>
          // Keep unsaved edits typed while the judge was reading.
          setView((old) => (old && old.draft.revision === v.draft.revision ?
            { ...old, review: v.review, reviewDigest: v.reviewDigest, reviewStale: v.reviewStale } : old)),
        (e: Error) => setError(`Review failed: ${e.message}`),
      )
      .finally(() => setReviewing(false));
  };
  const run = (path: string, init: RequestInit, done?: string) => {
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    api<DraftView>(path, init)
      .then((v) => {
        show(v);
        if (done) setSaved(done);
        // Every saved draft is reviewed.
        if (!v.v3) review();
      }, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const create = (replace: boolean) => {
    if (replace && !window.confirm("Draft again from the latest fit? Your edits to this draft are lost.")) return;
    run(`${base}/draft`, { method: "POST", body: JSON.stringify({ relocation, replace, ...(view && change(view)) }) });
  };
  const rewrite = () => {
    if (!view) return;
    if (!window.confirm("Write the headline, descriptor and Summary again? Your edits to them are lost; the rest stays.")) return;
    run(`${base}/draft/summary`, { method: "POST", body: JSON.stringify(change(view)) }, "Summary written.");
  };
  // Adding or taking back a Claim is your click: a new revision, reviewed when you ask.
  const changeClaim = (claim: string, method: "POST" | "DELETE", done: string) => {
    if (!view) return;
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    api<DraftView>(`${base}/claims/${claim}`, { method, body: JSON.stringify(change(view)) })
      .then((v) => {
        show(v);
        setSaved(done);
      }, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const save = () =>
    view && edit && run(`${base}/draft`, { method: "PUT", body: JSON.stringify({ ...change(view), draft: edit }) }, "Saved.");

  const title = generic ? `Generic CV: ${setupTitle ?? id}` : job ? `CV draft: ${job.job.title}` : "CV draft";
  const back = (
    <p>
      {generic ? <a href={CV_BASE}>← All CVs</a> : <a href={`${CV_BASE}/${id}`}>← Fit for this job</a>}
    </p>
  );

  if (view === undefined) return <Page title={title}>{error ? <Message tone="bad">{error}</Message> : <p className="cv-muted">Loading…</p>}</Page>;

  if (view === null)
    return (
      <Page title={title}>
        {back}
        {error && <Message tone="bad">{error}</Message>}
        <EmptyState
          title="No draft yet"
          action={
            <Button variant="primary" onClick={() => create(false)} disabled={busy || (!generic && (!job?.fit || !!job.v3 && job.fit.stale))}>
              {busy ? (generic ? "Drafting…" : "Drafting and writing the Summary…") : "Draft CV"}
            </Button>
          }
        >
          {generic ? (
            <p>
              Builds the CV from this setup's Claims (cvs/setups/{id}.md), each in its first approved wording, with the setup's headline. Name, contact,
              education, languages and each role's title and dates are always in.
            </p>
          ) : job && !job.fit ? (
            <p>Check the fit first: a draft uses only the Claims the check matched.</p>
          ) : (
            <p>
              Builds the CV from the Claims this job's fit allows, each in its first approved wording, and saves it in cvs/. Name,
              contact, education, languages and each role's title and dates are always in. Then the summary writer (a model call) writes the
              headline, descriptor and Summary from the posting, the fit and every approved Claim.
            </p>
          )}
          <label className="cv-check">
            <input type="checkbox" checked={relocation} onChange={(e) => setRelocation(e.target.checked)} /> The job needs a move:
            print "Open to relocation"
          </label>
        </EmptyState>
        <RevisionList target={id} versions={history} />
      </Page>
    );

  const stale = !generic && view.fitChecked !== view.draft.fit;
  const approved = currentVersion(view);
  return (
    <Page
      title={title}
      description={
        <>
          <code>{view.draft.id}</code> · revision {view.draft.revision} · edited {view.draft.edited}
          {generic ? <> · from the setup {view.draft.setup}</> : <> · from the fit of {view.draft.fit}</>}
        </>
      }
      actions={
        <>
          <Button variant="ghost" onClick={() => create(true)} disabled={busy}>
            Draft again
          </Button>
          {!generic && (
            <Button variant="ghost" onClick={rewrite} disabled={busy || dirty}>
              {busy ? "Working…" : "Rewrite summary"}
            </Button>
          )}
          <Button onClick={() => review(view)} disabled={busy || reviewing || dirty}>
            {reviewing ? "Reviewing…" : "Review"}
          </Button>
          {templates && (
            <select
              className="cv-select cv-select--sm"
              aria-label="Template"
              title={templates.templates.find((t) => t.id === selectedTemplate)?.description}
              value={selectedTemplate}
              onChange={(e) => setTemplate(e.target.value)}
              disabled={exporting || !!view.v3 && !!approved}
            >
              {templates.templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <Button onClick={() => lifecycle("approve",
            { accept: accepted, template: selectedTemplate, reviewDigest: view.reviewDigest })}
            disabled={busy || reviewing || dirty || !!view.v3 && !templates || !canApprove(view, accepted)}>
            {approved ? "Approved" : "Approve"}
          </Button>
          <Button onClick={exportCv} disabled={busy || exporting || dirty || !templates || !approved || !!view.exportBlocked}>
            {exporting ? "Exporting…" : "Export"}
          </Button>
          <Button onClick={() => show(view)} disabled={busy || !dirty}>
            Discard changes
          </Button>
          <Button variant="primary" onClick={save} disabled={busy || !dirty}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      {back}
      {error && <Message tone="bad">{error}</Message>}
      {saved && !dirty && <Message>{saved}</Message>}
      {stale && (
        <Message tone="warn">
          The fit was checked again on {view.fitChecked}. Claims this draft cites that it no longer picks are kept and marked "not in fit" (see Claims beyond the fit); Draft again uses the new list (and drops your edits).
        </Message>
      )}
      <ReviewStatus
        view={view}
        reviewing={reviewing}
        accepted={accepted}
        onAccept={(at, on) => setAccepted((old) => (on ? [...old, at] : old.filter((x) => x !== at)))}
      />
      <ApprovalStatus view={view} />
      {view.exportBlocked && <Message tone="warn">{view.exportBlocked}</Message>}
      <ExportStatus view={view} exporting={exporting} templates={templates?.templates ?? []} />
      <SendPanel
        view={view}
        applications={applications}
        guess={applications.includes(applicationSlug(job?.job.company)) ? applicationSlug(job?.job.company) : ""}
        busy={busy}
        onSend={(application) => lifecycle("sent", { application, generation: view.v3 ? "v3" : "v2" })}
      />
      {dirty ? <p className="cv-muted">Unsaved changes. Saving checks and reviews them again.</p> : <IssueSummary issues={view.issues} />}
      <ExtraClaims
        view={view}
        disabled={busy || dirty}
        onAdd={(id) => changeClaim(id, "POST", `Added ${id} to this CV. Add a line from it, then review again.`)}
        onRemove={(id) => changeClaim(id, "DELETE", `Took ${id} back.`)}
      />
      {edit && (
        <DraftEditor
          view={view}
          edit={edit}
          dirty={dirty}
          onChange={(e) => {
            setEdit(e);
            setDirty(true);
          }}
        />
      )}
      {view.v3 ? <RevisionList target={id} versions={history} onSent={(revision, generation) => {
        if (window.confirm("Record that you already sent the files from Revision " + revision + "?")) lifecycle("sent", { revision, generation });
      }} /> : <Versions view={view} />}
    </Page>
  );
}
