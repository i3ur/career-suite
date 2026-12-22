import type { v3 } from "@career/core";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PermissionPanel, AppShell, Badge, Button, Card, EmptyState, Message, Page, Section, Stat, Stats, Table, type NavItem, type Tone } from "@career/ui";
import type { CitedClaim, FitCounts, FitRow, FitView, JobsResponse, JobSummary, JobView, SetupsResponse, SetupSummary, Verdict } from "../view.ts";
import { api, CV_BASE } from "./api.ts";
import { DraftPage } from "./DraftPage.tsx";
import { LearnPage } from "./LearnPage.tsx";
import { MaterialPage } from "./MaterialPage.tsx";

/**
 * CV at /cv: job intake (save a posting) and the fit view of a
 * saved job at /cv/<JOB-id>, and its CV draft at /cv/<JOB-id>/draft (roadmap 1.4).
 * Generic CVs (roadmap 1.7) have no job: /cv/<SETUP-id>/draft drafts one from
 * a saved setup in cvs/setups/.
 */

export { CV_BASE };

export function cvNav(current: "home" | "cv"): NavItem[] {
  return [
    { label: "Home", href: "/", current: current === "home" },
    { label: "CV", href: CV_BASE, current: current === "cv" },
  ];
}

const VERDICT_TONE: Record<Verdict, Tone> = { strong: "good", partial: "warn", gap: "bad" };

export function VerdictBadge({ verdict }: { verdict?: Verdict }) {
  return verdict ? <Badge tone={VERDICT_TONE[verdict]}>{verdict}</Badge> : <Badge>not rated</Badge>;
}

/** Shown when the requirement list changed after the fit check. */
export function StaleFit({ stale }: { stale: boolean }) {
  return stale ? <Message tone="warn">The requirements or evidence changed since this check. Check again.</Message> : null;
}

function countsLine(counts: FitCounts): string {
  return `${counts.strong} strong, ${counts.partial} partial, ${counts.gap} gap`;
}

// ---------------------------------------------------------------- job list and intake

function Intake({ onSaved }: { onSaved: (id: string, created: boolean) => void }) {
  const [posting, setPosting] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    api<{ job: { id: string }; created: boolean }>("/jobs", {
      method: "POST",
      body: JSON.stringify({ posting, title: title || undefined, company: company || undefined }),
    })
      .then(({ job, created }) => onSaved(job.id, created))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <form className="cv-intake" onSubmit={submit}>
      <label>
        <span>Job posting</span>
        <textarea
          value={posting}
          onChange={(e) => setPosting(e.target.value)}
          rows={6}
          placeholder="Paste the posting text, its URL, or a file path on this Mac"
          required
        />
      </label>
      <div className="cv-intake-row">
        <label>
          <span>Title (optional)</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="From the posting when empty" />
        </label>
        <label>
          <span>Company (optional)</span>
          <input value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      </div>
      {error && <Message tone="bad">{error}</Message>}
      <div className="ck-row">
        <Button type="submit" variant="primary" disabled={busy || !posting.trim()}>
          {busy ? "Saving…" : "Save job"}
        </Button>
        <span className="cv-muted">Saves it into jobs/ in your data folder. Checking the fit is the next step.</span>
      </div>
    </form>
  );
}

export function SetupTable({ setups }: { setups: SetupSummary[] }) {
  return (
    <Table<SetupSummary>
      caption="Generic CV setups"
      rows={setups}
      rowKey={(s) => s.id}
      empty="No setups yet: add one in cvs/setups/ in your data folder."
      columns={[
        {
          key: "title",
          header: "Setup",
          cell: (s) => (
            <a href={`${CV_BASE}/${s.id}/draft`}>
              {s.title}
              {s.default && <Badge>default headline</Badge>}
            </a>
          ),
        },
        { key: "headline", header: "Headline", cell: (s) => s.headline || <span className="cv-muted">None</span> },
        { key: "claims", header: "Claims", numeric: true },
        {
          key: "draft",
          header: "Draft",
          cell: (s) => (s.draft ? `revision ${s.draft.revision}, edited ${s.draft.edited}` : <span className="cv-muted">Not drafted</span>),
        },
      ]}
    />
  );
}

function JobList() {
  const [data, setData] = useState<JobsResponse>();
  const [setups, setSetups] = useState<SetupsResponse>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    api<JobsResponse>("/jobs").then(setData, (e: Error) => setError(e.message));
    api<SetupsResponse>("/setups").then(setSetups, (e: Error) => setError(e.message));
  }, []);

  return (
    <Page title="CV" description="Save a job, check which of your Claims match it, then draft and edit its CV.">
      <Section title="New job">
        <Intake
          onSaved={(id, created) => {
            if (created) window.location.href = `${CV_BASE}/${id}`;
            else setNotice(`This posting is already saved as ${id}.`);
          }}
        />
        {notice && <Message>{notice}</Message>}
      </Section>
      <Section title="Saved jobs">
        {error && <Message tone="bad">Couldn't load the jobs: {error}</Message>}
        {data && (
          <Table<JobSummary>
            caption="Saved jobs"
            rows={data.jobs}
            rowKey={(job) => job.id}
            empty="No saved jobs yet."
            columns={[
              {
                key: "title",
                header: "Job",
                cell: (job) => (
                  <a href={`${CV_BASE}/${job.id}`}>
                    {job.title}
                    {job.company ? ` · ${job.company}` : ""}
                  </a>
                ),
              },
              { key: "saved", header: "Saved" },
              {
                key: "fit",
                header: "Fit",
                cell: (job) =>
                  job.fit ? (
                    <span>
                      {countsLine(job.fit.counts)} <span className="cv-muted">({job.fit.checked})</span>
                      {job.fit.stale && (
                        <>
                          {" "}
                          <Badge tone="warn">check again</Badge>
                        </>
                      )}
                    </span>
                  ) : (
                    <span className="cv-muted">Not checked</span>
                  ),
              },
              {
                key: "musts",
                header: "Musts strong",
                numeric: true,
                cell: (job) => (job.fit ? `${job.fit.counts.mustStrong} / ${job.fit.counts.musts}` : ""),
              },
            ]}
          />
        )}
      </Section>
      {data?.v3 && <p><a href={`${CV_BASE}/material`}>Manage CV Wordings and Setups</a></p>}
      <Section title="Learn from sent CVs">
        <p className="cv-muted">
          Wordings you improved by hand on sent CVs, proposed as the Claims' new defaults. <a href={`${CV_BASE}/learn`}>Open the proposals</a>
        </p>
      </Section>
      <Section title="Generic CVs">
        <p className="cv-muted">A CV for no job in particular, from a saved setup: its Claims and its headline.</p>
        {setups && <SetupTable setups={setups.setups} />}
      </Section>
    </Page>
  );
}

// ---------------------------------------------------------------- fit view

function Claims({ claims }: { claims: CitedClaim[] }) {
  if (!claims.length) return <span className="cv-muted">None</span>;
  return (
    <ul className="cv-claims">
      {claims.map((c) => (
        <li key={c.id}>
          <code>{c.id}</code>
          {c.missing ? <Badge tone="warn">not in the bank now</Badge> : <span> {c.text}</span>}
        </li>
      ))}
    </ul>
  );
}

function GapCell({ row }: { row: FitRow }) {
  if (!row.gap) return null;
  return (
    <span className="cv-gap">
      <code>{row.gap.id}</code>
      {row.gap.status === "closed" && <Badge>closed by you</Badge>}
    </span>
  );
}

export function FitTable({ fit }: { fit: FitView }) {
  return (
    <Table<FitRow>
      caption="Fit matrix"
      rows={fit.rows}
      rowKey={(row) => row.ref}
      columns={[
        { key: "ref", header: "", cell: (row) => <code>{row.ref}</code> },
        {
          key: "requirement",
          header: "Requirement",
          cell: (row) => (
            <>
              <div>{row.requirement}</div>
              <div className="cv-muted">{row.need === "must" ? "Must have" : "Nice to have"}</div>
            </>
          ),
        },
        { key: "verdict", header: "Fit", cell: (row) => <VerdictBadge verdict={row.verdict} /> },
        {
          key: "why",
          header: "Reasoning and evidence",
          cell: (row) => (
            <>
              <p className="cv-reason">{row.reasoning || <span className="cv-muted">The latest check has no line for this requirement.</span>}</p>
              {row.verdict && row.claims.length > 0 && <Claims claims={row.claims} />}
              <GapCell row={row} />
            </>
          ),
        },
      ]}
    />
  );
}

function JobPage({ id }: { id: string }) {
  const [view, setView] = useState<JobView>();
  const [models, setModels] = useState<JobsResponse["models"]>([]);
  const [model, setModel] = useState<string>("");
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [showPosting, setShowPosting] = useState(false);

  const load = useCallback(() => {
    api<JobView>(`/jobs/${id}`).then(setView, (e: Error) => setError(e.message));
  }, [id]);
  useEffect(() => {
    load();
    api<JobsResponse>("/jobs").then((r) => {
      setModels(r.models);
      setModel(r.defaultModel);
    }, () => {});
  }, [load]);

  const [review, setReview] = useState<v3.PermissionReview>();
  const [indices, choose] = useState<number[]>([]);
  async function check() {
    setChecking(true);
    setError(undefined);
    const post = <T,>(input: object) => api<T>("/jobs/" + id + "/check", { method: "POST", body: JSON.stringify({ model, ...input }) });
    try {
      if (view?.limited && !review) {
        const offered = await post<v3.PermissionReview>({ review: true });
        if (offered.choices.length) { setReview(offered); choose([]); return; }
      }
      setReview(undefined);
      const selection = review && indices.length ? { token: review.token, indices } : undefined;
      setView(await post<JobView>({ selection }));
    } catch (e) { setError(String(e)); }
    finally { setChecking(false); }
  }

  if (!view)
    return (
      <Page title="Job">
        {error ? <Message tone="bad">{error}</Message> : <p className="cv-muted">Loading…</p>}
      </Page>
    );

  const { job, fit } = view;
  return (
    <Page
      title={job.title}
      description={
        <>
          {job.company && <>{job.company} · </>}
          <code>{job.id}</code> · saved {job.saved}
          {job.url && (
            <>
              {" "}
              · <a href={job.url} target="_blank" rel="noreferrer">posting</a>
            </>
          )}
        </>
      }
      actions={
        <>
          {models.length > 0 && (
            <select className="cv-select" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model" disabled={checking || !!review}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
          <Button variant="primary" onClick={check} disabled={checking}>
            {checking ? "Checking… (a minute or two)" : review ? indices.length ? "Allow selected and check" : "Check public only" : fit ? "Check again" : "Check fit"}
          </Button>
        </>
      }
    >
      <p>
        <a href={CV_BASE}>← All jobs</a>
      </p>
      {error && <Message tone="bad">{error}</Message>}
      {review && <PermissionPanel review={review} indices={indices} choose={choose} cancel={() => setReview(undefined)} />}
      {!fit ? (
        <EmptyState title="Not checked yet">
          <p>Check fit rates each requirement against available evidence and saves the result in fits/ and gaps/.</p>
        </EmptyState>
      ) : (
        <>
          <Section title="Fit">
            <StaleFit stale={fit.stale} />
            <p>{fit.summary}</p>
            <Stats>
              <Stat label="Strong" value={fit.counts.strong} />
              <Stat label="Partial" value={fit.counts.partial} />
              <Stat label="Gap" value={fit.counts.gap} />
              <Stat label="Musts strong" value={`${fit.counts.mustStrong} / ${fit.counts.musts}`} />
            </Stats>
            <p className="cv-muted">
              Checked {fit.checked}
              {fit.model ? ` with ${fit.model}` : ""}. Gap and partial lines are in the gap list as GAP-… files.
            </p>
            <FitTable fit={fit} />
          </Section>
          <Section title="CV draft">
            <Card>
              {view.draft ? (
                <p>
                  Revision {view.draft.revision}, edited {view.draft.edited}, drafted from the fit of {view.draft.fit}
                  {view.draft.fit !== fit.checked && <Badge tone="warn">fit checked again since</Badge>}
                </p>
              ) : (
                <p className="cv-muted">{view.v3 ? "No Draft yet. The page selects approved Wordings using this Fit." :
                  "No draft yet. A draft uses only the Claims below, plus your name, contact, education, languages and role headings."}</p>
              )}
              <Button variant="primary" href={`${CV_BASE}/${job.id}/draft`}>
                {view.draft ? "Open the draft" : "Draft a CV"}
              </Button>
            </Card>
          </Section>
          <Section title={view.v3 ? "Fit evidence" : "Claims a CV for this job may use"}>
            <Card>
              <p className="cv-muted">{view.v3 ? "Evidence cited by strong and partial Fit results." :
                "Every Claim a strong or partial line cites. A job CV uses only these."}</p>
              <Claims claims={fit.cvClaims} />
            </Card>
          </Section>
        </>
      )}
      <Section title="Posting">
        <Button size="sm" variant="ghost" onClick={() => setShowPosting((v) => !v)}>
          {showPosting ? "Hide the saved text" : "Show the saved text"}
        </Button>
        {showPosting && <pre className="cv-posting">{job.posting}</pre>}
      </Section>
    </Page>
  );
}

/** The job id in a /cv/<id> path, if any. */
export function jobIdFromPath(pathname: string): string | undefined {
  return pathname.match(/^\/cv\/(JOB-[A-Z0-9-]+)\/?$/)?.[1];
}

/** The job or generic setup id in a /cv/<id>/draft path, if any. */
export function draftJobFromPath(pathname: string): string | undefined {
  return pathname.match(/^\/cv\/((?:JOB|SETUP)-[A-Z0-9-]+)\/draft\/?$/)?.[1];
}

export function CvApp({ pathname }: { pathname: string }) {
  const id = jobIdFromPath(pathname);
  const draft = draftJobFromPath(pathname);
  const page = /^\/cv\/learn\/?$/.test(pathname) ? (
    <LearnPage />
  ) : /^\/cv\/material\/?$/.test(pathname) ? (
    <MaterialPage />
  ) : draft ? (
    <DraftPage id={draft} />
  ) : id ? (
    <JobPage id={id} />
  ) : (
    <JobList />
  );
  return <AppShell nav={cvNav("cv")}>{page}</AppShell>;
}
