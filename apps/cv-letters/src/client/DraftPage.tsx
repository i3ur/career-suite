import { useCallback, useEffect, useState } from "react";
import { Badge, Button, EmptyState, Message, Page, Section } from "@career/ui";
import type { DraftIssue, DraftLine } from "@career/core";
import type { DraftClaim, DraftEdit, DraftView, JobView } from "../view.ts";
import { api, CV_BASE } from "./api.ts";

/**
 * The CV draft of a saved job at /cv/<JOB-id>/draft (roadmap 1.4). Every line
 * shows the Claims it cites; you edit the text, reorder, delete, cite another
 * allowed Claim, or add a line from a Claim no line uses yet. Saving checks
 * the Claims against the job's fit.
 */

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

/** Where a line sits, as the server's issues name it: `summary.0`, `role.ROLE-X.2`. */
type Where = { key: LineKey } | { role: string };
const atOf = (w: Where, i: number) => ("key" in w ? `${w.key}.${i}` : `role.${w.role}.${i}`);

export function toEdit(view: DraftView): DraftEdit {
  const d = structuredClone(view.draft);
  return {
    header: d.header,
    summary: d.summary,
    skills: d.skills,
    education: d.education,
    languages: d.languages,
    roles: Object.fromEntries(d.roles.map((r) => [r.role, r.bullets])),
  };
}

function citedIn(edit: DraftEdit): Set<string> {
  const lines = [...edit.header, ...edit.summary, ...edit.skills, ...edit.education, ...edit.languages, ...Object.values(edit.roles).flat()];
  return new Set(lines.flatMap((l) => l.claims));
}

const ISSUE_TONE: Record<DraftIssue["level"], "bad" | "warn" | "info"> = { error: "bad", warning: "warn", note: "info" };

function ClaimChip({ claim, id, onRemove }: { claim?: DraftClaim; id: string; onRemove?: () => void }) {
  const title = claim?.missing ? "Not an eligible Claim in the bank now" : claim?.wordings.join("\n") || claim?.text;
  return (
    <span className="cv-chip" title={title}>
      <code>{id}</code>
      {claim && !claim.approved && !claim.missing && <Badge tone="warn">not approved</Badge>}
      {claim && (claim.missing || !claim.allowed) && <Badge tone="bad">not allowed</Badge>}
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
  issues: DraftIssue[];
  citable: string[];
  first: boolean;
  last: boolean;
  onChange: (line: DraftLine) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const { line, claims, issues, onChange } = props;
  // The Claim list is long: shown only when asked for, so each line stays light.
  const [citing, setCiting] = useState(false);
  const wordings = [...new Set(line.claims.flatMap((id) => claims[id]?.wordings ?? []))].filter((w) => w !== line.text);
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
            <ClaimChip key={id} id={id} claim={claims[id]} onRemove={() => onChange({ ...line, claims: line.claims.filter((c) => c !== id) })} />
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
        <div key={i.code} className={`cv-issue cv-issue--${ISSUE_TONE[i.level]}`}>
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
              issues={props.dirty ? [] : view.issues.filter((x) => x.at === atOf(where, i))}
              citable={props.citable.filter((id) => !line.claims.includes(id))}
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
  const lines = (s: { key: LineKey; title: string }) => (
    <Section key={s.key} title={s.title}>
      <LinesEditor {...common} lines={edit[s.key]} where={{ key: s.key }} onChange={(l) => onChange({ ...edit, [s.key]: l })} />
    </Section>
  );
  return (
    <>
      {LINE_SECTIONS.map(lines)}
      <Section title="Professional Experience">
        {view.draft.roles.map((r) => (
          <div key={r.role} className="cv-role">
            <h3>{r.heading}</h3>
            <div className="cv-line-meta">
              <span className="cv-muted">{r.dates}</span>
              {r.claims.map((id) => (
                <ClaimChip key={id} id={id} claim={view.claims[id]} />
              ))}
            </div>
            <LinesEditor
              {...common}
              lines={edit.roles[r.role] ?? []}
              where={{ role: r.role }}
              onChange={(l) => onChange({ ...edit, roles: { ...edit.roles, [r.role]: l } })}
            />
          </div>
        ))}
      </Section>
      {TAIL_SECTIONS.map(lines)}
    </>
  );
}

function IssueSummary({ issues }: { issues: DraftIssue[] }) {
  const count = (level: DraftIssue["level"]) => issues.filter((i) => i.level === level).length;
  return (
    <p className="cv-muted">
      {count("error")} refused, {count("warning")} warnings, {count("note")} lines in your own wording (review checks them in roadmap 1.5).
    </p>
  );
}

export function DraftPage({ id }: { id: string }) {
  const [job, setJob] = useState<JobView>();
  const [view, setView] = useState<DraftView | null>();
  const [edit, setEdit] = useState<DraftEdit>();
  const [dirty, setDirty] = useState(false);
  const [relocation, setRelocation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();

  const show = useCallback((v: DraftView) => {
    setView(v);
    setEdit(toEdit(v));
    setDirty(false);
  }, []);

  useEffect(() => {
    api<JobView>(`/jobs/${id}`).then(setJob, (e: Error) => setError(e.message));
    api<DraftView>(`/jobs/${id}/draft`).then(show, () => setView(null));
  }, [id, show]);

  const run = (path: string, init: RequestInit, done?: string) => {
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    api<DraftView>(path, init)
      .then((v) => {
        show(v);
        if (done) setSaved(done);
      }, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const create = (replace: boolean) => {
    if (replace && !window.confirm("Draft again from the latest fit? Your edits to this draft are lost.")) return;
    run(`/jobs/${id}/draft`, { method: "POST", body: JSON.stringify({ relocation, replace }) });
  };
  const save = () =>
    view && edit && run(`/jobs/${id}/draft`, { method: "PUT", body: JSON.stringify({ revision: view.draft.revision, draft: edit }) }, "Saved.");

  const title = job ? `CV draft: ${job.job.title}` : "CV draft";
  const back = (
    <p>
      <a href={`${CV_BASE}/${id}`}>← Fit for this job</a>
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
            <Button variant="primary" onClick={() => create(false)} disabled={busy || !job?.fit}>
              {busy ? "Drafting…" : "Draft CV"}
            </Button>
          }
        >
          {job && !job.fit ? (
            <p>Check the fit first: a draft uses only the Claims the check matched.</p>
          ) : (
            <p>
              Builds the CV from the Claims this job's fit allows, each in its first approved wording, and saves it in cvs/. Name,
              contact, education, languages and each role's title and dates are always in.
            </p>
          )}
          <label className="cv-check">
            <input type="checkbox" checked={relocation} onChange={(e) => setRelocation(e.target.checked)} /> The job needs a move:
            print "Open to relocation"
          </label>
        </EmptyState>
      </Page>
    );

  const stale = view.fitChecked !== view.draft.fit;
  return (
    <Page
      title={title}
      description={
        <>
          <code>{view.draft.id}</code> · revision {view.draft.revision} · edited {view.draft.edited} · from the fit of {view.draft.fit}
        </>
      }
      actions={
        <>
          <Button variant="ghost" onClick={() => create(true)} disabled={busy}>
            Draft again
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
          The fit was checked again on {view.fitChecked}. Lines citing Claims it no longer allows are marked; Draft again uses the new list (and drops your edits).
        </Message>
      )}
      {dirty ? <p className="cv-muted">Unsaved changes. Saving checks them again.</p> : <IssueSummary issues={view.issues} />}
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
    </Page>
  );
}
