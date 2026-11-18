import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, Message, Page, Section } from "@career/ui";
import type { DraftLine } from "@career/core";
import type { LetterView, MotivationsResponse, MotivationSummary } from "../view.ts";
import { api, CV_BASE } from "./api.ts";
import { applicationSlug } from "./DraftPage.tsx";

/**
 * A saved job's cover letter at /cv/<JOB-id>/letter (roadmap 1.8). First your
 * motivation: why you want this job, in your words, with your past
 * motivations beside it to reuse passages from. Then the agent drafts the
 * letter from the motivation and the Claims the job's fit allows; every
 * paragraph shows what it cites. Review, approve, export and mark sent work
 * as for a CV. All motivations are listed at /cv/motivations.
 */

const MOTIVATION_ID = /^MOT-/;

/** Splits a motivation into passages you can reuse one at a time. */
export function passages(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function PastMotivations({ current, onUse }: { current: string; onUse: (text: string) => void }) {
  const [list, setList] = useState<MotivationSummary[]>();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && !list) api<MotivationsResponse>("/motivations").then((r) => setList(r.motivations), () => setList([]));
  }, [open, list]);
  const others = (list ?? []).filter((m) => m.job !== current);
  return (
    <div className="cv-past">
      <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>
        {open ? "Hide past motivations" : "Reuse from past motivations"}
      </Button>
      {open && !list && <p className="cv-muted">Loading…</p>}
      {open && list && !others.length && <p className="cv-muted">No other motivations yet.</p>}
      {open &&
        others.map((m) => (
          <Card key={m.id}>
            <p>
              <strong>{m.title}</strong> <span className="cv-muted">· edited {m.edited}</span>
            </p>
            {passages(m.text).map((p, i) => (
              <div key={i} className="cv-passage">
                <p>{p}</p>
                <Button size="sm" variant="ghost" onClick={() => onUse(p)}>
                  Use this passage
                </Button>
              </div>
            ))}
          </Card>
        ))}
    </div>
  );
}

function MotivationEditor({ view, busy, onSave }: { view: LetterView; busy: boolean; onSave: (text: string) => void }) {
  const saved = view.motivation?.text ?? "";
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const company = view.job.company || "this company";
  return (
    <Section title="Your motivation">
      <p>
        Why do you want this job at {company}? Write it in your own words: what draws you to the company, the work, the place. The letter's
        motivation says only what you write here.
      </p>
      <textarea className="cv-motivation" value={text} rows={8} onChange={(e) => setText(e.target.value)} aria-label="Your motivation" />
      <div className="ck-row">
        <Button variant="primary" onClick={() => onSave(text)} disabled={busy || !text.trim() || text.trim() === saved}>
          {view.motivation ? "Save motivation" : "Save"}
        </Button>
        {view.motivation && <span className="cv-muted">Saved {view.motivation.edited} in motivations/{view.motivation.id}.md</span>}
      </div>
      <PastMotivations current={view.job.id} onUse={(p) => setText((t) => (t.trim() ? `${t.trim()}\n\n${p}` : p))} />
    </Section>
  );
}

function SourceChip({ id, view, onRemove }: { id: string; view: LetterView; onRemove?: () => void }) {
  const claim = view.claims[id];
  const mot = MOTIVATION_ID.test(id);
  const title = mot ? view.motivation?.text : claim?.missing ? "Not an eligible Claim in the bank now" : claim?.wordings.join("\n") || claim?.text;
  return (
    <span className="cv-chip" title={title}>
      <code>{mot ? "your motivation" : id}</code>
      {claim && !claim.approved && !claim.missing && <Badge tone="warn">not approved</Badge>}
      {!mot && (!claim || claim.missing || !claim.allowed) && <Badge tone="bad">not allowed</Badge>}
      {onRemove && (
        <button type="button" className="cv-chip-x" onClick={onRemove} aria-label={`Stop citing ${id}`}>
          ×
        </button>
      )}
    </span>
  );
}

function ParagraphEditor(props: {
  line: DraftLine;
  view: LetterView;
  shown: string[];
  first: boolean;
  last: boolean;
  onChange: (line: DraftLine) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const { line, view, onChange } = props;
  const [citing, setCiting] = useState(false);
  const motId = view.motivation?.id;
  const citable = [...(motId ? [motId] : []), ...Object.values(view.claims).filter((c) => c.allowed).map((c) => c.id)].filter((id) => !line.claims.includes(id));
  return (
    <li className="cv-line">
      <div className="cv-line-row">
        <textarea
          className="cv-line-text"
          value={line.text}
          rows={Math.max(1, Math.ceil(line.text.length / 90))}
          onChange={(e) => onChange({ ...line, text: e.target.value.replace(/\n/g, " ") })}
          aria-label="Paragraph"
        />
        <div className="cv-line-tools">
          <Button size="sm" variant="ghost" onClick={() => props.onMove(-1)} disabled={props.first} aria-label="Move up">
            ↑
          </Button>
          <Button size="sm" variant="ghost" onClick={() => props.onMove(1)} disabled={props.last} aria-label="Move down">
            ↓
          </Button>
          <Button size="sm" variant="ghost" onClick={props.onDelete} aria-label="Delete paragraph">
            ✕
          </Button>
        </div>
      </div>
      <div className="cv-line-meta">
        {line.claims.length ? (
          line.claims.map((id) => <SourceChip key={id} id={id} view={view} onRemove={() => onChange({ ...line, claims: line.claims.filter((c) => c !== id) })} />)
        ) : (
          <span className="cv-muted">Cites nothing (fine for the greeting, sign-off and a polite closing)</span>
        )}
        {citing ? (
          <select
            className="cv-select cv-select--sm"
            value=""
            aria-label="Cite a source"
            onChange={(e) => {
              if (e.target.value) onChange({ ...line, claims: [...line.claims, e.target.value] });
              setCiting(false);
            }}
          >
            <option value="">Cite…</option>
            {citable.map((id) => (
              <option key={id} value={id}>
                {MOTIVATION_ID.test(id) ? "Your motivation" : `${id}: ${view.claims[id]?.text.slice(0, 90)}`}
              </option>
            ))}
          </select>
        ) : (
          citable.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setCiting(true)}>
              + Source
            </Button>
          )
        )}
      </div>
      {props.shown.map((message, i) => (
        <div key={i} className="cv-issue cv-issue--bad">
          {message}
        </div>
      ))}
    </li>
  );
}

/** Findings for a line: the live code check and the current review's judge flags. */
function findingsAt(view: LetterView, at: string): string[] {
  const r = view.review && view.letter && view.review.revision === view.letter.revision ? view.review : undefined;
  return [...view.issues.filter((f) => f.at === at).map((f) => f.message), ...(r?.judge.filter((f) => f.at === at).map((f) => `Review: says more than its sources. ${f.reason}`) ?? [])];
}

export function LetterPage({ id }: { id: string }) {
  const [view, setView] = useState<LetterView>();
  const [body, setBody] = useState<DraftLine[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [relocation, setRelocation] = useState(false);
  const [accepted, setAccepted] = useState<string[]>([]);
  const [applications, setApplications] = useState<string[]>([]);
  const [application, setApplication] = useState("");
  const base = `/jobs/${id}`;

  const show = useCallback((v: LetterView) => {
    setView(v);
    setBody(structuredClone(v.letter?.body ?? []));
    setDirty(false);
    setAccepted([]);
  }, []);

  useEffect(() => {
    api<LetterView>(`${base}/letter`).then(show, (e: Error) => setError(e.message));
    api<{ applications: string[] }>("/applications").then((r) => setApplications(r.applications), () => {});
  }, [base, show]);
  useEffect(() => {
    const guess = applicationSlug(view?.job.company);
    if (applications.includes(guess)) setApplication(guess);
  }, [applications, view?.job.company]);

  const run = (label: string, path: string, init: RequestInit, then?: () => void) => {
    setBusy(label);
    setError(undefined);
    return api<LetterView>(path, init)
      .then((v) => {
        show(v);
        then?.();
      }, (e: Error) => setError(e.message))
      .finally(() => setBusy(undefined));
  };
  const review = () => run("review", `${base}/letter/review`, { method: "POST", body: "{}" });
  const step = (name: "approve" | "export" | "sent", extra: Record<string, unknown> = {}) =>
    view?.letter && run(name, `${base}/letter/${name}`, { method: "POST", body: JSON.stringify({ revision: view.letter.revision, ...extra }) });

  if (!view) return <Page title="Cover letter">{error ? <Message tone="bad">{error}</Message> : <p className="cv-muted">Loading…</p>}</Page>;

  const letter = view.letter;
  const r = view.review && letter && view.review.revision === letter.revision ? view.review : undefined;
  const version = letter && view.versions.find((v) => v.revision === letter.revision);
  const canApprove = !!r && !version && !r.code.length && r.judge.every((f) => accepted.includes(f.at)) && !dirty;
  const exported = view.export && letter && view.export.revision === letter.revision ? view.export : undefined;
  const files = `/api/cv${base}/letter`;
  const set = (i: number, l: DraftLine) => {
    setBody((b) => b.map((x, j) => (j === i ? l : x)));
    setDirty(true);
  };

  return (
    <Page
      title={`Cover letter: ${view.title}`}
      description={
        letter ? (
          <>
            <code>{letter.id}</code> · revision {letter.revision} · edited {letter.edited} · from the fit of {letter.fit}
          </>
        ) : undefined
      }
      actions={
        letter && (
          <>
            <Button variant="ghost" onClick={() => window.confirm("Draft the letter again? Your edits to it are lost.") && run("draft", `${base}/letter`, { method: "POST", body: JSON.stringify({ replace: true, relocation: letter.relocation }) }, review)} disabled={!!busy || !view.motivation}>
              Draft again
            </Button>
            <Button onClick={review} disabled={!!busy || dirty}>
              {busy === "review" ? "Reviewing…" : "Review"}
            </Button>
            <Button onClick={() => step("approve", { accept: accepted })} disabled={!!busy || !canApprove}>
              {version ? "Approved" : "Approve"}
            </Button>
            <Button onClick={() => step("export")} disabled={!!busy || dirty || !version}>
              {busy === "export" ? "Exporting…" : "Export"}
            </Button>
            <Button onClick={() => show(view)} disabled={!!busy || !dirty}>
              Discard changes
            </Button>
            <Button
              variant="primary"
              onClick={() => run("save", `${base}/letter`, { method: "PUT", body: JSON.stringify({ revision: letter.revision, letter: { header: letter.header, body } }) }, review)}
              disabled={!!busy || !dirty}
            >
              {busy === "save" ? "Saving…" : "Save"}
            </Button>
          </>
        )
      }
    >
      <p>
        <a href={`${CV_BASE}/${id}`}>← Fit for this job</a> · <a href={`${CV_BASE}/motivations`}>All motivations</a>
      </p>
      {error && <Message tone="bad">{error}</Message>}
      <MotivationEditor view={view} busy={!!busy} onSave={(text) => run("motivation", `${base}/motivation`, { method: "PUT", body: JSON.stringify({ text }) })} />

      {!letter ? (
        <EmptyState
          title="No letter yet"
          action={
            <Button
              variant="primary"
              onClick={() => run("draft", `${base}/letter`, { method: "POST", body: JSON.stringify({ relocation }) }, review)}
              disabled={!!busy || !view.motivation || !view.fitChecked}
            >
              {busy === "draft" ? "Drafting… (a minute or two)" : "Draft letter"}
            </Button>
          }
        >
          {!view.fitChecked ? (
            <p>Check the fit first: the letter uses only the Claims the check matched.</p>
          ) : !view.motivation ? (
            <p>Save your motivation first: the letter starts from it.</p>
          ) : (
            <p>The agent writes 3 to 5 paragraphs from your motivation and the Claims this job's fit allows, then the review checks every paragraph.</p>
          )}
          <label className="cv-check">
            <input type="checkbox" checked={relocation} onChange={(e) => setRelocation(e.target.checked)} /> The job needs a move: print "Open to relocation"
          </label>
        </EmptyState>
      ) : (
        <>
          {view.motivation && letter.motivation !== view.motivation.edited && (
            <Message tone="warn">You edited your motivation on {view.motivation.edited}, after this letter was drafted. Edit the letter, or draft again.</Message>
          )}
          {view.fitChecked && letter.fit !== view.fitChecked && <Message tone="warn">The fit was checked again on {view.fitChecked}. Lines citing Claims it no longer allows are marked.</Message>}
          {busy === "review" ? (
            <Message>Reviewing revision {letter.revision}: the code check, then the judge reads each paragraph against its sources (about a minute)…</Message>
          ) : !r ? (
            <Message tone="warn">{view.review ? `The review is out of date: it checked revision ${view.review.revision}.` : "Not reviewed yet."}</Message>
          ) : r.result === "clean" ? (
            <Message tone="good">Review clean ({r.checked}): every paragraph cites its sources, numbers match, and the judge found nothing added in {r.judged} paragraphs.</Message>
          ) : (
            <Message tone="bad">
              Review found {r.code.length + r.judge.length} problems ({r.checked}): they show under their paragraphs.
              {!r.code.length &&
                r.judge.map((f) => (
                  <label key={f.at} className="cv-check">
                    <input
                      type="checkbox"
                      checked={version ? true : accepted.includes(f.at)}
                      disabled={!!version}
                      onChange={(e) => setAccepted((a) => (e.target.checked ? [...a, f.at] : a.filter((x) => x !== f.at)))}
                    />{" "}
                    I disagree with the flag on paragraph {Number(f.at.split(".")[1]) + 1}: approve over it
                  </label>
                ))}
            </Message>
          )}
          {version ? (
            <Message tone="good">
              Approved revision {version.revision} on {version.approved}
              {version.sent && <> · marked sent on {version.sent}{version.application ? ` (PDF copied to applications/${version.application})` : ""}</>}.
            </Message>
          ) : (
            <p className="cv-muted">Revision {letter.revision} isn't approved yet. Approve needs its review; export renders only an approved revision.</p>
          )}
          {exported && (
            <Message tone="good">
              Exported revision {exported.revision} ({exported.exported}): <a href={`${files}/export/docx`}>DOCX</a> · <a href={`${files}/export/pdf`}>PDF</a>
            </Message>
          )}
          {version && !version.sent && exported && (
            <div className="ck-row">
              <select className="cv-select cv-select--sm" aria-label="Application folder" value={application} onChange={(e) => setApplication(e.target.value)}>
                <option value="">Don't copy it to an application folder</option>
                {applications.map((a) => (
                  <option key={a} value={a}>
                    Copy the PDF to applications/{a}
                  </option>
                ))}
              </select>
              <Button variant="primary" onClick={() => step("sent", { application })} disabled={!!busy}>
                Mark sent
              </Button>
            </div>
          )}

          <Section title="Letter">
            <div className="cv-letter-header">
              {letter.header.map((l, i) => (
                <div key={i} className="cv-line-meta">
                  <span className={i === 0 ? "cv-letter-name" : undefined}>{l.text}</span>
                  {l.claims.map((c) => (
                    <SourceChip key={c} id={c} view={view} />
                  ))}
                  {!dirty && findingsAt(view, `header.${i}`).map((m, j) => <span key={j} className="cv-issue cv-issue--bad">{m}</span>)}
                </div>
              ))}
            </div>
            {dirty && <p className="cv-muted">Unsaved changes. Saving checks and reviews them again.</p>}
            <ol className="cv-lines">
              {body.map((l, i) => (
                <ParagraphEditor
                  key={i}
                  line={l}
                  view={view}
                  shown={dirty ? [] : findingsAt(view, `body.${i}`)}
                  first={i === 0}
                  last={i === body.length - 1}
                  onChange={(x) => set(i, x)}
                  onMove={(by) => {
                    const next = [...body];
                    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
                    setBody(next);
                    setDirty(true);
                  }}
                  onDelete={() => {
                    setBody(body.filter((_, j) => j !== i));
                    setDirty(true);
                  }}
                />
              ))}
            </ol>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setBody([...body, { text: "New paragraph.", claims: [] }]);
                setDirty(true);
              }}
            >
              + Paragraph
            </Button>
          </Section>

          {view.versions.length > 0 && (
            <Section title="Versions">
              <ol className="cv-lines">
                {view.versions.map((v) => (
                  <li key={v.id} className="cv-line">
                    <strong>Revision {v.revision}</strong> · approved {v.approved}
                    {v.sent ? (
                      <>
                        {" "}
                        · sent {v.sent}: <a href={`${files}/versions/${v.revision}/pdf`}>PDF</a> · <a href={`${files}/versions/${v.revision}/docx`}>DOCX</a>
                      </>
                    ) : (
                      <span className="cv-muted"> · not sent</span>
                    )}
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

/** Every saved motivation at /cv/motivations, newest first, to read and reuse. */
export function MotivationsPage() {
  const [list, setList] = useState<MotivationSummary[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    api<MotivationsResponse>("/motivations").then((r) => setList(r.motivations), (e: Error) => setError(e.message));
  }, []);
  return (
    <Page title="Motivations" description="Why you wanted each job, in your words. Open a job's letter to write a new one; reuse passages from these there.">
      <p>
        <a href={CV_BASE}>← All jobs</a>
      </p>
      {error && <Message tone="bad">{error}</Message>}
      {list && !list.length && <EmptyState title="No motivations yet">Open a saved job and choose Cover letter to write the first one.</EmptyState>}
      {list?.map((m) => (
        <Section key={m.id} title={m.title}>
          <p className="cv-muted">
            Edited {m.edited} · <a href={`${CV_BASE}/${m.job}/letter`}>{m.letter ? "Open the letter" : "Write the letter"}</a>
          </p>
          {passages(m.text).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </Section>
      ))}
    </Page>
  );
}
