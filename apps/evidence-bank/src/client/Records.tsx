import { useState } from "react";
import { Badge, Button, Message, Page, Section } from "@career/ui";
import type { BrowserData } from "../records.ts";
import { call } from "./BankApp.tsx";

type Data = Extract<BrowserData, { revision: string }>;
type Item = Data["records"][number];
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const url = "/api/bank/records";

export function Records({ data, refresh }: { data: Data; refresh: () => void }) {
  const [id, select] = useState(locationId);
  const [query, search] = useState("");
  const record = data.records.find(r => r.id === id) ?? data.records[0]!;
  function open(key: string) {
    select(key);
    window.history.replaceState(null, "", "/bank/" + key);
  }
  return <Page title="Evidence Bank" description="Confirmed records · Private workspace">
    <div className="eb-layout eb-records">
      <aside><input aria-label="Search records" placeholder="Search records" value={query} onChange={e => search(e.target.value)} />
        {["Context", "Claims", "Sources"].map(group => <section key={group}><h3>{group}</h3>
          {data.records.filter(r => r.group === group && pretty(r.draft).toLowerCase().includes(query.toLowerCase())).map(r =>
            <button key={r.id} aria-current={r === record} onClick={() => open(r.id)}>{r.id}</button>)}
        </section>)}
      </aside>
      <Detail key={record.id} record={record} revision={data.revision} open={open} refresh={refresh} />
    </div>
  </Page>;
}

function locationId() {
  return typeof window === "undefined" ? "" : window.location.pathname.split("/").at(-1);
}

function Detail({ record: r, revision, open, refresh }: { record: Item; revision: string; open: (id: string) => void; refresh: () => void }) {
  const [editing, edit] = useState(false);
  const [body, setBody] = useState(r.draft.body);
  const [fields, setFields] = useState(() => Object.entries(r.draft.frontmatter).filter(([k]) => !["id", "kind"].includes(k))
    .map(([key, value]) => ({ key, plain: typeof value === "string" && key !== "disclosure", text: typeof value === "string" && key !== "disclosure" ? value : pretty(value) })));
  const [preview, review] = useState<{ token: string; removing: boolean; details: { review: unknown; affected: string[]; context: unknown; sources: unknown } }>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  async function submit(removing: boolean, token?: string) {
    wait(true);
    fail("");
    try {
      const frontmatter: Record<string, unknown> = { id: r.id, kind: r.kind };
      if (!removing) for (const { key, text, plain } of fields) {
        if (!text.trim()) continue;
        if (!key || Object.hasOwn(frontmatter, key)) throw new Error("Provide a unique field name.");
        frontmatter[key] = plain ? text : JSON.parse(text);
      }
      const result = await call<{ token: string; review: unknown; affected: string[]; context: unknown; sources: unknown }>("POST", url, { revision, id: r.id, delete: removing,
        record: { frontmatter, body }, token, confirmed: !!token });
      if (token) { review(undefined); refresh(); }
      else review({ token: result.token, removing, details: result });
    } catch (e) { fail(String(e)); }
    finally { wait(false); }
  }
  const link = (id: string) => <button key={id} onClick={() => open(id)}>{id}</button>;
  return <article>
    <Badge tone="good">Confirmed {r.confirmed_at}</Badge>
    <h2>{r.id}</h2>
    {error && <Message tone="bad">{error}</Message>}
    {preview ? <Section title="Review proposed changes">
      <p>Affected records · {preview.details.affected.join(", ")}</p>
      <pre>{pretty(preview.details.review)}</pre>
      <details><summary>Relationships and context</summary><pre>{pretty(preview.details.context)}</pre></details>
      <details><summary>Supporting Sources</summary><pre>{pretty(preview.details.sources)}</pre></details>
      <Button disabled={busy} onClick={() => submit(preview.removing, preview.token)}>Confirm {preview.removing ? "deletion" : "changes"}</Button>
      <Button disabled={busy} onClick={() => review(undefined)}>Back</Button>
    </Section> : editing ? <Section title="Edit record">
      <p>Use JSON for lists, groups, disclosure and new fields. Leave a field blank to remove it. Enter plain Markdown for the body.</p>
      {fields.map(({ key, text, plain }, i) => <label key={i}>
        <input aria-label="Field name" value={key} onChange={e => setFields(fields.map((f,j) => i === j ? { ...f, key: e.target.value } : f))} />
        {!plain && <small>JSON</small>}
        <textarea aria-label={key} rows={Math.min(15, text.split("\n").length + 1)} value={text}
          onChange={e => setFields(fields.map((f,j) => i === j ? { ...f, text: e.target.value } : f))} />
      </label>)}
      <Button onClick={() => setFields([...fields, { key: "", text: "", plain: false }])}>Add field</Button>
      <label>Body<textarea rows={8} value={body} onChange={e => setBody(e.target.value)} /></label>
      <Button disabled={busy} onClick={() => submit(false)}>Preview changes</Button>
      <Button onClick={() => edit(false)}>Back</Button>
    </Section> : <>
      <Button onClick={() => { fail(""); edit(true); }}>Edit</Button>
      <Button disabled={busy} onClick={() => submit(true)}>Preview deletion</Button>
      {r.fields.map(f => <section key={f.path}><h4>{f.path}</h4>
        <pre>{Array.isArray(f.value) ? f.value.join(", ") : String(f.value)}</pre><small>{typeof f.disclosure === "string" ? f.disclosure : "Restricted · " + f.disclosure.instructions}</small>
        <div>{f.sources.map(link)}</div></section>)}
      <Section title="Relationships">{r.outgoing.map(l => <div key={pretty(l)}>{l.field} → {link(l.to)}</div>)}
        {r.incoming.map(l => <div key={pretty(l)}>{link(l.from)} → {l.field}</div>)}</Section>
      <Section title="Context">{Object.entries(r.context).map(([name, value]) => <div key={name}>
        {name} · {value.status} {value.ids.map(link)}
        {value.paths.map(path => <p key={pretty(path)}>{path.map(l => l.field + " → " + l.to).join(" · ")}</p>)}</div>)}</Section>
      {r.kind === "skill" && <Section title="Usage">{r.usage.map(u => <div key={pretty(u)}>{link(u.id)} {u.path} · {u.context.role.status} {u.context.role.ids.map(link)}</div>)}</Section>}
    </>}
  </article>;
}
