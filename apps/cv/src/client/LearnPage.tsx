import { useEffect, useState } from "react";
import { Button, Card, EmptyState, Message, Page } from "@career/ui";
import type { LearnProposal } from "@career/core";
import type { LearnResponse } from "../view.ts";
import { api, CV_BASE } from "./api.ts";

/**
 * Learn from sent CVs at /cv/learn: a line you reworded the same way on two
 * sent CVs, proposed as an approved Wording for later CVs. Decline stops
 * proposing it. The bank never changes.
 */

function ProposalCard({ p, busy, onDecide }: { p: LearnProposal; busy: boolean; onDecide: (id: string, d: "accept" | "decline") => void }) {
  return (
    <Card>
      <p>
        <code>{p.claim}</code>
      </p>
      {p.current && <p className="cv-muted">Now: {p.current}</p>}
      <p>
        <strong>Your wording:</strong> {p.value}
      </p>
      <p className="cv-muted">Sent CVs: {p.sources.join(", ")}</p>
      <div className="ck-row">
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => window.confirm(`Approve "${p.value}" for reuse with ${p.claim}?`) && onDecide(p.id, "accept")}
        >
          Accept
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(p.id, "decline")}>
          Decline
        </Button>
        <span className="cv-muted">{p.id}</span>
      </div>
    </Card>
  );
}

export function LearnPage() {
  const [data, setData] = useState<LearnResponse>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<LearnResponse>("/learn").then(setData, (e: Error) => setError(e.message));
  }, []);
  const decide = (id: string, d: "accept" | "decline") => {
    setBusy(true);
    setError(undefined);
    api<LearnResponse>(`/learn/${id}/${d}`, { method: "POST", body: "{}" })
      .then(setData, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <Page title="Learn from sent CVs" description="Repeated edits from sent CVs. Accept to approve the exact Wording and citations for reuse.">
      <p>
        <a href={CV_BASE}>← All jobs</a>
      </p>
      {error && <Message tone="bad">{error}</Message>}
      {data?.done && <Message tone="good">{data.done}</Message>}
      {!data && !error && <p className="cv-muted">Loading…</p>}
      {data && !data.proposals.length && <EmptyState title="Nothing to learn yet">No line was reworded the same way on two sent CVs.</EmptyState>}
      {data?.proposals.map((p) => <ProposalCard key={p.id} p={p} busy={busy} onDecide={decide} />)}
    </Page>
  );
}
