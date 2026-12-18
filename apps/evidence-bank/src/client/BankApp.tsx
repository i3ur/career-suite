import { Records } from "./Records.tsx";
import type { BrowserData } from "../records.ts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell, Badge, Button, Message, Page, type NavItem, type Tone } from "@career/ui";
import type { Approval, ClaimsResponse, ClaimView, DeleteResult, EntityRef, UsageResponse } from "../view.ts";

export const BANK_BASE = "/bank";

export function bankNav(): NavItem[] {
  return [
    { label: "Home", href: "/" },
    { label: "Evidence Bank", href: BANK_BASE, current: true },
    { label: "CV", href: "/cv" },
  ];
}

/** `/bank/CLM-…` → the Claim id. */
export function claimIdFromPath(pathname: string): string | undefined {
  return pathname.match(/^\/bank\/(CLM-[A-Z0-9-]+)\/?$/)?.[1];
}

export async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `the server answered ${res.status}`);
  return data as T;
}

const APPROVAL: Record<Approval, { tone: Tone; label: string }> = {
  approved: { tone: "good", label: "Approved" },
  changed: { tone: "warn", label: "Changed since approval" },
  none: { tone: "neutral", label: "Not approved" },
};

export function ApprovalBadge({ approval }: { approval: Approval }) {
  const { tone, label } = APPROVAL[approval];
  return <Badge tone={tone}>{label}</Badge>;
}

const KIND_BY_PREFIX: [string, string][] = [
  ["ROLE-", "Roles"],
  ["PROJ-", "Projects"],
  ["CLM-", "Claims"],
  ["STORY-", "Stories"],
  ["SIT-", "Situation"],
  ["Q-", "Questions"],
  ["UCN-", "Notes"],
  ["LOG-", "Log"],
];
const groupOf = (id: string): string => KIND_BY_PREFIX.find(([prefix]) => id.startsWith(prefix))?.[1] ?? "Other";
const GROUP_ORDER = KIND_BY_PREFIX.map(([, group]) => group).concat("Other");

function groupIds(ids: string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const id of ids) groups.set(groupOf(id), [...(groups.get(groupOf(id)) ?? []), id]);
  return GROUP_ORDER.filter((group) => groups.has(group)).map((group) => [group, groups.get(group)!]);
}

export interface Filters {
  text: string;
  type: string;
  visibility: string;
  approval: string;
}

export const NO_FILTERS: Filters = { text: "", type: "", visibility: "", approval: "" };

/** Claims matching the filters; text matches the id, statement, wordings and tags. */
export function filterClaims(claims: ClaimView[], filters: Filters): ClaimView[] {
  const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean);
  return claims.filter((claim) => {
    if (filters.type && claim.type !== filters.type) return false;
    if (filters.visibility && claim.visibility !== filters.visibility) return false;
    if (filters.approval && claim.approval !== filters.approval) return false;
    const hay = [claim.id, claim.statement, ...claim.wording, ...claim.tags, ...claim.links.map((l) => l.id)].join(" ").toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

const distinct = (values: string[]): string[] => [...new Set(values)].filter(Boolean).sort();

export function ClaimList(props: {
  claims: ClaimView[];
  total: number;
  selected?: string;
  filters: Filters;
  options: { types: string[]; visibilities: string[] };
  onFilters: (filters: Filters) => void;
  onSelect: (id: string) => void;
}) {
  const { claims, selected, filters, onFilters } = props;
  const set = (key: keyof Filters) => (event: { target: { value: string } }) => onFilters({ ...filters, [key]: event.target.value });
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <aside className="eb-list">
      <div className="eb-filters">
        <input className="eb-input" type="search" placeholder="Search id, statement, wording, tag, link" value={filters.text} onChange={set("text")} />
        <div className="eb-filter-row">
          <select className="eb-input" value={filters.type} onChange={set("type")} aria-label="Type">
            <option value="">Any type</option>
            {props.options.types.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
          <select className="eb-input" value={filters.visibility} onChange={set("visibility")} aria-label="Visibility">
            <option value="">Any visibility</option>
            {props.options.visibilities.map((visibility) => (
              <option key={visibility}>{visibility}</option>
            ))}
          </select>
          <select className="eb-input" value={filters.approval} onChange={set("approval")} aria-label="Approval">
            <option value="">Any status</option>
            <option value="approved">Approved</option>
            <option value="changed">Changed since approval</option>
            <option value="none">Not approved</option>
          </select>
        </div>
        <p className="eb-muted">
          {claims.length === props.total ? `${props.total} Claims` : `${claims.length} of ${props.total} Claims`}. ↑ ↓ or j k to move.
        </p>
      </div>
      <ol className="eb-items" ref={listRef}>
        {claims.map((claim) => (
          <li key={claim.id}>
            <a
              href={`${BANK_BASE}/${claim.id}`}
              aria-current={claim.id === selected ? "true" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                props.onSelect(claim.id);
              }}
            >
              <span className="eb-item-id">
                {claim.id}
                {claim.approval !== "approved" && <span className={`eb-dot eb-dot--${claim.approval}`} title={APPROVAL[claim.approval].label} />}
              </span>
              <span className="eb-item-text">{claim.statement}</span>
            </a>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function EntityLink(props: { id: string; entities: Record<string, EntityRef>; missing?: boolean; field?: string; onSelect: (id: string) => void }) {
  const { id, entities } = props;
  const entity = entities[id];
  if (props.missing || !entity) {
    return (
      <li className="eb-link eb-link--missing">
        <code>{id}</code> <Badge tone="bad">not in the bank</Badge>
      </li>
    );
  }
  const head = (
    <>
      <code>{id}</code>
      {props.field && props.field !== "links" && <span className="eb-field">{props.field}</span>}
      <span className="eb-link-label">{entity.label}</span>
    </>
  );
  if (entity.kind === "claim") {
    return (
      <li className="eb-link">
        <a
          href={`${BANK_BASE}/${id}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            props.onSelect(id);
          }}
        >
          {head}
        </a>
      </li>
    );
  }
  return (
    <li className="eb-link">
      {entity.body ? (
        <details>
          <summary>{head}</summary>
          <pre className="eb-body">{entity.body}</pre>
          <p className="eb-muted">bank/{entity.file}</p>
        </details>
      ) : (
        <span>{head}</span>
      )}
    </li>
  );
}

export function Connections(props: { claim: ClaimView; entities: Record<string, EntityRef>; onSelect: (id: string) => void }) {
  const { claim, entities, onSelect } = props;
  const fieldOf = new Map(claim.links.map((link) => [link.id, link]));
  const notes = claim.evidence.filter((item) => !item.startsWith("source: "));
  const plainSources = claim.evidence.filter((item) => item.startsWith("source: ")).map((item) => item.slice(8));
  return (
    <div className="eb-connections">
      {claim.links.length === 0 && <p className="eb-muted">Links to nothing.</p>}
      {groupIds(claim.links.map((link) => link.id)).map(([group, ids]) => (
        <div key={group}>
          <h3>{group}</h3>
          <ul>
            {ids.map((id) => (
              <EntityLink key={id} id={id} entities={entities} field={fieldOf.get(id)?.field} missing={fieldOf.get(id)?.missing} onSelect={onSelect} />
            ))}
          </ul>
        </div>
      ))}
      <div>
        <h3>Evidence</h3>
        <ul>
          {notes.map((id) => (
            <EntityLink key={id} id={id} entities={entities} missing={!entities[id]} onSelect={onSelect} />
          ))}
          {plainSources.map((source) => (
            <li key={source} className="eb-link">
              <span className="eb-field">source</span> {source}
            </li>
          ))}
          {claim.sources.map((source) => (
            <li key={source} className="eb-link">
              <span className="eb-field">file</span> <code>bank/{source}</code>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3>Linked from</h3>
        {claim.linkedFrom.length === 0 ? (
          <p className="eb-muted">Nothing in the bank links to this Claim.</p>
        ) : (
          groupIds(claim.linkedFrom).map(([group, ids]) => (
            <div key={group}>
              <h4>{group}</h4>
              <ul>
                {ids.map((id) => (
                  <EntityLink key={id} id={id} entities={entities} onSelect={onSelect} />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ClaimEditor(props: { claim: ClaimView; busy: boolean; onSave: (statement: string, wording: string[]) => void; onCancel: () => void }) {
  const [statement, setStatement] = useState(props.claim.statement);
  const [wording, setWording] = useState<string[]>(props.claim.wording.length ? props.claim.wording : [""]);
  const changed = statement.trim() !== props.claim.statement || JSON.stringify(wording.map((w) => w.trim()).filter(Boolean)) !== JSON.stringify(props.claim.wording);
  return (
    <form
      className="eb-editor"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(statement, wording);
      }}
    >
      <label>
        <span>
          Statement <span className="eb-muted">(the fact, never printed)</span>
        </span>
        <textarea className="eb-input" rows={3} value={statement} onChange={(event) => setStatement(event.target.value)} />
      </label>
      <div className="eb-editor-wordings">
        <span>
          Wordings <span className="eb-muted">(the shapes it may print in)</span>
        </span>
        {wording.map((text, index) => (
          <div className="eb-wording-row" key={index}>
            <textarea
              className="eb-input"
              rows={2}
              value={text}
              aria-label={`Wording ${index + 1}`}
              onChange={(event) => setWording(wording.map((w, i) => (i === index ? event.target.value : w)))}
            />
            <Button size="sm" variant="ghost" onClick={() => setWording(wording.filter((_, i) => i !== index))} aria-label={`Remove wording ${index + 1}`}>
              Remove
            </Button>
          </div>
        ))}
        <div>
          <Button size="sm" onClick={() => setWording([...wording, ""])}>
            Add wording
          </Button>
        </div>
      </div>
      {props.claim.approval === "approved" && changed && (
        <Message tone="warn">Saving changes the approved text: the Claim will need your approval again before CVs use it and before career-data commits pass.</Message>
      )}
      <div className="eb-actions">
        <Button type="submit" variant="primary" disabled={props.busy || !changed || !statement.trim()}>
          {props.busy ? "Saving…" : "Save to bank"}
        </Button>
        <Button variant="ghost" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function DeletePanel(props: {
  claim: ClaimView;
  usage?: UsageResponse;
  busy: boolean;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const { claim, usage } = props;
  return (
    <div className="eb-delete">
      <Message tone="bad">
        Delete <code>{claim.id}</code>? Its file <code>bank/{claim.file}</code> goes away
        {claim.linkedFrom.length > 0 ? (
          <>
            , and its id is taken out of the links of {claim.linkedFrom.length} {claim.linkedFrom.length === 1 ? "entity" : "entities"}: {claim.linkedFrom.join(", ")}
          </>
        ) : null}
        . career-data is a git repo, so <code>git restore</code> brings it back until you commit.
      </Message>
      {!usage ? (
        <p className="eb-muted">Looking for CVs, fits and applications that mention it…</p>
      ) : usage.files.length === 0 ? (
        <p className="eb-muted">No file outside the bank mentions it.</p>
      ) : (
        <div>
          <p>
            {usage.files.length} {usage.files.length === 1 ? "file" : "files"} outside the bank mention it. They are not changed; a CV draft that cites it will get a review finding.
          </p>
          <ul className="eb-usage">
            {usage.files.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="eb-actions">
        <Button variant="primary" onClick={props.onDelete} disabled={props.busy}>
          {props.busy ? "Deleting…" : `Delete ${claim.id}`}
        </Button>
        <Button variant="ghost" onClick={props.onCancel} disabled={props.busy}>
          Keep it
        </Button>
      </div>
    </div>
  );
}

type Mode = { name: "view" } | { name: "edit" } | { name: "delete"; usage?: UsageResponse };

export function ClaimDetail(props: {
  claim: ClaimView;
  entities: Record<string, EntityRef>;
  onSelect: (id: string) => void;
  onChanged: (claim: ClaimView) => void;
  onDeleted: (result: DeleteResult) => void;
}) {
  const { claim } = props;
  const [mode, setMode] = useState<Mode>({ name: "view" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    setMode({ name: "view" });
    setError(undefined);
    setNotice(undefined);
  }, [claim.id]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const url = `/api/bank/claims/${claim.id}`;
  const save = (statement: string, wording: string[]) =>
    run(async () => {
      const { claim: next } = await call<{ claim: ClaimView }>("PUT", url, { revision: claim.revision, statement, wording });
      props.onChanged(next);
      setMode({ name: "view" });
      setNotice(`Saved to bank/${next.file}.`);
    });
  const approve = () =>
    run(async () => {
      const { claim: next } = await call<{ claim: ClaimView }>("POST", `${url}/approve`, { revision: claim.revision });
      props.onChanged(next);
      setNotice("Approved: the stamp now matches this statement and these wordings.");
    });
  const askDelete = () => {
    setMode({ name: "delete" });
    call<UsageResponse>("GET", `${url}/usage`)
      .then((usage) => setMode((current) => (current.name === "delete" ? { name: "delete", usage } : current)))
      .catch((failure: Error) => setError(failure.message));
  };
  const remove = () =>
    run(async () => {
      props.onDeleted(await call<DeleteResult>("DELETE", url, { revision: claim.revision }));
    });

  return (
    <section className="eb-detail" aria-label={claim.id}>
      <header className="eb-detail-head">
        <div>
          <h2>{claim.id}</h2>
          <div className="eb-badges">
            <Badge tone="info">{claim.type}</Badge>
            <Badge>{claim.visibility}</Badge>
            {claim.level && <Badge>{claim.level}</Badge>}
            <ApprovalBadge approval={claim.approval} />
          </div>
        </div>
        {mode.name === "view" && (
          <div className="eb-actions">
            {claim.approval !== "approved" && claim.wording.length > 0 && (
              <Button size="sm" onClick={approve} disabled={busy}>
                Approve wordings
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={() => setMode({ name: "edit" })}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" onClick={askDelete}>
              Delete
            </Button>
          </div>
        )}
      </header>
      {error && <Message tone="bad">{error}</Message>}
      {notice && <Message tone="good">{notice}</Message>}
      {mode.name === "edit" ? (
        <ClaimEditor claim={claim} busy={busy} onSave={save} onCancel={() => setMode({ name: "view" })} />
      ) : (
        <>
          <div className="eb-field-block">
            <h3>Statement</h3>
            <p className="eb-statement">{claim.statement}</p>
          </div>
          <div className="eb-field-block">
            <h3>Wordings</h3>
            {claim.wording.length === 0 ? (
              <p className="eb-muted">No wordings: it can't print on a CV or in a letter.</p>
            ) : (
              <ul className="eb-wordings">
                {claim.wording.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
          </div>
          {mode.name === "delete" && <DeletePanel claim={claim} usage={mode.usage} busy={busy} onDelete={remove} onCancel={() => setMode({ name: "view" })} />}
        </>
      )}
      {claim.tags.length > 0 && (
        <div className="eb-tags">
          {claim.tags.map((tag) => (
            <span key={tag} className="eb-tag">
              {tag}
            </span>
          ))}
        </div>
      )}
      <Connections claim={claim} entities={props.entities} onSelect={props.onSelect} />
      <p className="eb-muted eb-meta">
        bank/{claim.file}
        {claim.checked && ` · checked ${claim.checked}`}
        {claim.as_of && ` · as of ${claim.as_of}`}
        {claim.review_after && ` · review after ${claim.review_after}`}
      </p>
    </section>
  );
}

type Load = { state: "loading" } | { state: "ready"; data: ClaimsResponse } | { state: "failed"; error: string };

export function BankApp({ pathname }: { pathname: string }) {
  const [records, setRecords] = useState<BrowserData>();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [selected, setSelected] = useState<string | undefined>(claimIdFromPath(pathname));
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [deletedNote, setDeletedNote] = useState<string>();

  const refresh = useCallback(() => {
    call<BrowserData>("GET", "/api/bank/records")
      .then(async (result) => {
        if (result.records) return setRecords(result);
        setRecords(undefined);
        setLoad({ state: "ready", data: await call<ClaimsResponse>("GET", "/api/bank/claims") });
      })
      .catch((error: Error) => { setRecords(undefined); setLoad({ state: "failed", error: error.message }); });
  }, []);
  useEffect(refresh, [refresh]);

  const select = useCallback((id: string) => {
    setSelected(id);
    window.history.pushState(null, "", `${BANK_BASE}/${id}`);
  }, []);
  useEffect(() => {
    const onPop = () => setSelected(claimIdFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const data = load.state === "ready" ? load.data : undefined;
  const visible = useMemo(() => (data ? filterClaims(data.claims, filters) : []), [data, filters]);
  const options = useMemo(
    () => ({ types: distinct(data?.claims.map((c) => c.type) ?? []), visibilities: distinct(data?.claims.map((c) => c.visibility) ?? []) }),
    [data],
  );
  const current = data?.claims.find((claim) => claim.id === selected) ?? (selected ? undefined : visible[0]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const step = event.key === "ArrowDown" || event.key === "j" ? 1 : event.key === "ArrowUp" || event.key === "k" ? -1 : 0;
      if (!step || visible.length === 0) return;
      event.preventDefault();
      const index = current ? visible.findIndex((claim) => claim.id === current.id) : -1;
      const next = visible[Math.min(visible.length - 1, Math.max(0, index + step))];
      if (next) select(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, current, select]);

  const changed = (claim: ClaimView) =>
    setLoad((prev) =>
      prev.state === "ready" ? { state: "ready", data: { ...prev.data, claims: prev.data.claims.map((c) => (c.id === claim.id ? claim : c)) } } : prev,
    );
  const deleted = (result: DeleteResult) => {
    const index = visible.findIndex((claim) => claim.id === result.deleted);
    const next = visible[index + 1] ?? visible[index - 1];
    setDeletedNote(
      `Deleted ${result.deleted}.` + (result.updated.length ? ` Took its id out of ${result.updated.map((f) => `bank/${f}`).join(", ")}.` : ""),
    );
    if (next) select(next.id);
    else setSelected(undefined);
    refresh();
  };

  let body;
  if (load.state === "loading") body = <p className="eb-muted">Reading the bank…</p>;
  else if (load.state === "failed") body = <Message tone="bad">Can't read the bank: {load.error}</Message>;
  else
    body = (
      <>
        {deletedNote && <Message tone="good">{deletedNote}</Message>}
        {load.data.issues > 0 && (
          <Message tone="warn">
            {load.data.issues} bank files could not be read. Run <code>npm run bank -- check</code>.
          </Message>
        )}
        <div className="eb-layout">
          <ClaimList
            claims={visible}
            total={load.data.claims.length}
            selected={current?.id}
            filters={filters}
            options={options}
            onFilters={setFilters}
            onSelect={select}
          />
          {current ? (
            <ClaimDetail key={current.id} claim={current} entities={load.data.entities} onSelect={select} onChanged={changed} onDeleted={deleted} />
          ) : (
            <p className="eb-muted">{selected ? `No Claim ${selected} in the bank.` : "Pick a Claim."}</p>
          )}
        </div>
      </>
    );

  if (records?.records) return <AppShell nav={bankNav()}><Records key={records.revision} data={records} refresh={refresh} /></AppShell>;
  return (
    <AppShell nav={bankNav()}>
      <Page title="Claims" description={data ? <>Every Claim in <code>{data.dir}</code>, with what it links to and what links to it.</> : undefined}>
        {body}
      </Page>
    </AppShell>
  );
}
