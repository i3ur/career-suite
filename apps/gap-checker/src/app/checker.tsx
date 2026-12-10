"use client";

import { useState } from "react";
import type { GapResponse } from "@/lib/gap-service";
import { MODELS, type ModelId } from "@/lib/models";
import styles from "./page.module.css";

type Response = GapResponse;

const VERDICT_LABEL = { strong: "Strong", partial: "Partial", gap: "Gap" } as const;

export default function Checker({ defaultModel }: { defaultModel: ModelId }) {
  const [posting, setPosting] = useState("");
  const [model, setModel] = useState<ModelId>(defaultModel);
  const [result, setResult] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function check() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posting, model }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setResult(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={styles.main}>
      <h1>Gap checker</h1>
      <p className={styles.lead}>Paste a job posting, its URL or a local file path. Every match cites your evidence bank.</p>

      <textarea
        className={styles.posting}
        value={posting}
        onChange={(e) => setPosting(e.target.value)}
        placeholder="Job posting text, URL or file path (.txt, .md, .html)"
        rows={12}
      />
      <div className={styles.controls}>
        <button className={styles.button} onClick={check} disabled={loading || posting.trim().length === 0}>
          {loading ? "Checking… (about a minute)" : "Check fit"}
        </button>
        <label className={styles.model}>
          Model{" "}
          <select value={model} onChange={(e) => setModel(e.target.value as ModelId)} disabled={loading}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className={styles.error}>{error}</p>}

      {result && (
        <section className={styles.report}>
          {result.fetched && (
            <details className={styles.fetched}>
              <summary>
                Read from{" "}
                {result.fetched.source === "file" ? (
                  result.fetched.url
                ) : (
                  <a href={result.fetched.url} target="_blank" rel="noreferrer">
                    {result.fetched.title ?? result.fetched.url}
                  </a>
                )}{" "}
                ({{ "json-ld": "structured posting data", "page-text": "page text", file: "local file" }[result.fetched.source]},{" "}
                {result.fetched.text.length.toLocaleString()} characters)
              </summary>
              <pre>{result.fetched.text}</pre>
            </details>
          )}

          <p>{result.report.summary}</p>

          {result.issues.length > 0 && (
            <div className={styles.issues}>
              <strong>Citation check fixed {result.issues.length} problem(s):</strong>
              <ul>
                {result.issues.map((issue, i) => (
                  <li key={i}>
                    {issue.requirement}: {issue.problem}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <table className={styles.table}>
            <thead>
              <tr>
                <th>Requirement</th>
                <th>Verdict</th>
                <th>Why, with evidence</th>
              </tr>
            </thead>
            <tbody>
              {result.report.requirements.map((r, i) => (
                <tr key={i}>
                  <td>
                    {r.requirement}
                    {r.kind === "nice" && <span className={styles.nice}> (nice to have)</span>}
                  </td>
                  <td className={styles[r.verdict]}>{VERDICT_LABEL[r.verdict]}</td>
                  <td>
                    <p>{r.reasoning}</p>
                    {r.claimIds.map((id) => (
                      <p key={id} className={styles.cite}>
                        <code>{id}</code> {result.evidence[id]}
                      </p>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className={styles.meta}>
            {result.mode} · {result.model} · {result.stats.requirements} requirements · {result.stats.citations} citations ·{" "}
            {result.stats.inventedCitations} invented · {result.usage?.inputTokens ?? "?"} in /{" "}
            {result.usage?.outputTokens ?? "?"} out tokens ({result.usage?.cacheReadTokens ?? 0} cached)
          </p>
        </section>
      )}
    </main>
  );
}
