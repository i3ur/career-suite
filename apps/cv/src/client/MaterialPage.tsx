import { useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, Message, Page, Section } from "@career/ui";
import type { v3 } from "@career/core";
import type { Wording } from "../v3/material.ts";
import { api, CV_BASE } from "./api.ts";

type Preview = {
  token: string;
  proposals?: { proposed: Wording; support: { citation: v3.Citation; value: string | string[] }[] }[];
  proposed?: { title: string; headline: string; descriptor: string };
  selected?: Wording[];
};

function citations(input: string): v3.Citation[] {
  return input.trim().split(/\s+/).filter(Boolean).map(key => {
    const [id, ...path] = key.split(".");
    return { id: id!, ...(path.length && { path: path.join(".") }) };
  });
}

function idPart(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function MaterialPage() {
  const [wordings, setWordings] = useState<Wording[]>([]);
  const [kind, setKind] = useState<"wording" | "setup">("wording");
  const [pending, setPending] = useState<{ path: string; body: Record<string, unknown>; preview: Preview }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reload = () => api<{ wordings: Wording[] }>("/wordings").then(value => setWordings(value.wordings), (e: Error) => setError(e.message));
  useEffect(() => { void reload(); }, []);

  const preview = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "").trim();
    const path = kind === "wording" ? "/wordings" : "/setups";
    const body = kind === "wording" ? { wordings: [{
      id: "WORDING-" + idPart(field("id")), text: field("text"), section: field("section"), citations: citations(field("cites")),
      role: field("role") || undefined, project: field("project") || undefined, roleTags: field("tags").split(/\s+/).filter(Boolean),
      use: field("use"),
    }] } : { setup: {
      id: "SETUP-" + idPart(field("title")), title: field("title"), headline: field("headline"),
      descriptor: field("descriptor"), headlineCitations: citations(field("cites")),
      descriptorCitations: citations(field("descriptorCites")), wordings: field("wordings").split(/\s+/).filter(Boolean),
    } };
    setError("");
    setNotice("");
    setBusy(true);
    api<Preview>(path, { method: "POST", body: JSON.stringify(body) })
      .then(result => setPending({ path, body, preview: result }), (error: Error) => setError(error.message))
      .finally(() => setBusy(false));
  };
  const apply = () => {
    if (!pending) return;
    setError("");
    setBusy(true);
    api(pending.path, { method: "POST", body: JSON.stringify({ ...pending.body, token: pending.preview.token, confirmed: true }) })
      .then(() => { setNotice(pending.path === "/wordings" ? "Wording approved." : "Setup saved."); setPending(undefined); void reload(); },
        (error: Error) => setError(error.message)).finally(() => setBusy(false));
  };
  return <Page title="CV Wordings and Setups">
    <p><a href={CV_BASE}>← CVs</a></p>
    {error && <Message tone="bad">{error}</Message>}
    {notice && <Message tone="good">{notice}</Message>}
    <Section title="Reusable CV material">
      <label>What to prepare <select className="cv-select" value={kind} disabled={busy || !!pending}
        onChange={e => setKind(e.target.value === "setup" ? "setup" : "wording")}>
        <option value="wording">Wording</option><option value="setup">Generic Setup</option>
      </select></label>
      <form className="cv-intake" onSubmit={preview} key={kind}>
        {kind === "wording" ? <>
          <label><span>Wording name</span><input name="id" required /></label>
          <label><span>Exact CV text</span><input name="text" required /></label>
          <label><span>Section</span><select name="section" className="cv-select">
            <option value="experience">Experience</option><option value="skills">Skills</option><option value="projects">Projects</option><option value="summary">Summary</option>
          </select></label>
          <label><span>Fits</span><select name="use" className="cv-select">
            <option value="any">Any CV</option><option value="job">Job CVs only</option><option value="none">No CV</option>
          </select></label>
          <label><span>Role ID for explicit placement</span><input name="role" /></label>
          <label><span>Project ID</span><input name="project" /></label>
          <label><span>Target-role tags</span><input name="tags" /></label>
        </> : <>
          <label><span>Generic target</span><input name="title" required /></label>
          <label><span>Headline</span><input name="headline" /></label>
          <label><span>Descriptor</span><input name="descriptor" /></label>
          <label><span>Descriptor citations</span><input name="descriptorCites" /></label>
          <label><span>Wording IDs in order</span><textarea name="wordings" rows={3} /></label>
        </>}
        <label><span>{kind === "setup" ? "Headline citations" : "Supporting citations"}</span>
          <input name="cites" required={kind === "wording"} placeholder="Record IDs and optional dotted field paths" /></label>
        <Button type="submit" disabled={busy || !!pending}>Preview</Button>
      </form>
    </Section>
    {pending && <Section title={pending.path === "/wordings" ? "Review Wording and evidence" : "Review generic Setup"}>
      {pending.preview.proposals?.map(p => <Card key={p.proposed.id}>
        <strong>{p.proposed.text}</strong>
        <ul>{p.support.map(f => <li key={JSON.stringify(f.citation)}>
          <code>{[f.citation.id, f.citation.path].filter(Boolean).join(".")}</code> · {String(f.value)}
        </li>)}</ul>
      </Card>)}
      {pending.preview.proposed && <p>{pending.preview.proposed.title} · {pending.preview.proposed.headline}</p>}
      {pending.preview.selected && <ol>{pending.preview.selected.map(w => <li key={w.id}>{w.text}</li>)}</ol>}
      <div className="ck-row">
        <Button variant="primary" onClick={apply} disabled={busy}>{pending.path === "/wordings" ? "Approve Wording" : "Save Setup"}</Button>
        <Button onClick={() => setPending(undefined)} disabled={busy}>Cancel</Button>
      </div>
    </Section>}
    {!!wordings.length && <Section title="Saved Wordings">
      <ul>{wordings.map(w => <li key={w.id}><code>{w.id}</code> · {w.text}
        {(w.use === "job" || w.use === "none") && <Badge tone="neutral">{w.use === "job" ? "Job CVs only" : "No CV"}</Badge>}</li>)}</ul>
    </Section>}
  </Page>;
}
