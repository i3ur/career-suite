import { useState } from "react";
import { AppShell, Badge, Button, Message, Page, Section, Table, type NavItem, type Tone } from "@career/ui";
import type { FetchedPosting, GapResponse, Requirement } from "../gap-service.ts";
import { DEFAULT_MODEL, MODELS, type ModelId } from "../models.ts";

export const GAP_BASE = "/gap";

export function gapNav(): NavItem[] {
  return [
    { label: "Home", href: "/" },
    { label: "Gap Checker", href: GAP_BASE, current: true },
    { label: "CV", href: "/cv" },
  ];
}

const VERDICT: Record<Requirement["verdict"], { tone: Tone; label: string }> = {
  strong: { tone: "good", label: "Strong" },
  partial: { tone: "warn", label: "Partial" },
  gap: { tone: "bad", label: "Gap" },
};

const SOURCE: Record<FetchedPosting["source"], string> = {
  "json-ld": "structured posting data",
  "page-text": "page text",
  file: "local file",
};

/** Asks the home server, which passes the request on to the Gap Checker service. */
async function requestReport(posting: string, model: ModelId): Promise<GapResponse> {
  const res = await fetch("/api/gap/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ posting, model }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `the server answered ${res.status}`);
  return body as GapResponse;
}

export function Fetched({ fetched }: { fetched: FetchedPosting }) {
  return (
    <details className="gc-fetched">
      <summary>
        Read from{" "}
        {fetched.source === "file" ? (
          fetched.url
        ) : (
          <a href={fetched.url} target="_blank" rel="noreferrer">
            {fetched.title ?? fetched.url}
          </a>
        )}{" "}
        ({SOURCE[fetched.source]}, {fetched.text.length.toLocaleString("en")} characters)
      </summary>
      <pre>{fetched.text}</pre>
    </details>
  );
}

/** One gap report: summary, citation fixes, the requirement table and its numbers. */
export function Report({ result }: { result: GapResponse }) {
  const rows = result.report.requirements.map((requirement, index) => ({ ...requirement, index }));
  return (
    <>
      {result.fetched && <Fetched fetched={result.fetched} />}
      <Section title="Summary">
        <p>{result.report.summary}</p>
      </Section>
      {result.issues.length > 0 && (
        <Message tone="warn">
          <strong>The citation check fixed {result.issues.length} problem(s):</strong>
          <ul>
            {result.issues.map((issue, i) => (
              <li key={i}>
                {issue.requirement}: {issue.problem}
              </li>
            ))}
          </ul>
        </Message>
      )}
      <Section title="Requirements">
        <Table
          caption="Requirements and the evidence for each"
          rowKey={(row) => String(row.index)}
          columns={[
            {
              key: "requirement",
              header: "Requirement",
              cell: (row) => (
                <>
                  {row.requirement}
                  {row.kind === "nice" && <span className="gc-muted"> (nice to have)</span>}
                </>
              ),
            },
            { key: "verdict", header: "Verdict", cell: (row) => <Badge tone={VERDICT[row.verdict].tone}>{VERDICT[row.verdict].label}</Badge> },
            {
              key: "reasoning",
              header: "Why, with evidence",
              cell: (row) => (
                <>
                  <p className="gc-reasoning">{row.reasoning}</p>
                  {row.claimIds.map((id) => (
                    <p key={id} className="gc-cite">
                      <code>{result.citations?.[id] ? [result.citations[id].id, result.citations[id].path].filter(Boolean).join(".") : id}</code> {result.evidence[id]}
                    </p>
                  ))}
                </>
              ),
            },
          ]}
          rows={rows}
          empty="The report found no requirements."
        />
      </Section>
      <p className="gc-muted">
        {result.mode} · {result.model} · {result.stats.requirements} requirements · {result.stats.citations} citations ·{" "}
        {result.stats.inventedCitations} invented · {result.usage?.inputTokens ?? "?"} in / {result.usage?.outputTokens ?? "?"} out tokens (
        {result.usage?.cacheReadTokens ?? 0} cached)
      </p>
    </>
  );
}

export function GapApp() {
  const [posting, setPosting] = useState("");
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [result, setResult] = useState<GapResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function check() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await requestReport(posting, model));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell nav={gapNav()}>
      <Page title="Gap Checker" description="Paste a job posting, its URL or a local file path. Every match cites your Evidence Bank.">
        <div className="gc-form">
          <textarea
            disabled={loading}
            value={posting}
            onChange={(e) => setPosting(e.target.value)}
            placeholder="Job posting text, URL or file path (.txt, .md, .html)"
            aria-label="Job posting"
            rows={12}
          />
          <div className="ck-row">
            <Button variant="primary" onClick={() => void check()} disabled={loading || posting.trim().length === 0}>
              {loading ? "Checking… (about a minute)" : "Check fit"}
            </Button>
            <select className="gc-select" value={model} onChange={(e) => setModel(e.target.value as ModelId)} aria-label="Model" disabled={loading}>
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {error && <Message tone="bad">{error}</Message>}
        {result && <Report result={result} />}
      </Page>
    </AppShell>
  );
}
