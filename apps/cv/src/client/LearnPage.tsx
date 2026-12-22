import { useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, Message, Page } from "@career/ui";
import type { LearnProposal } from "@career/core";
import type { LearnResponse } from "../view.ts";
import { api, CV_BASE } from "./api.ts";

/**
 * Learn from sent CVs at /cv/learn (roadmap 1.9): a Claim you reworded the
 * same way on two sent CVs, proposed as its new first wording so later CVs
 * start from it. Accept writes it into the bank; decline stops proposing it.
 */

/** Where a proposal comes from, in words. */
export function proposalOrigin(p: Pick<LearnProposal, "group" | "sources">): string {
  const from = p.group === "cv-app" ? "CVs sent from this app" : `Career Tracker's ${p.group} CVs`;
  return `${from}: ${p.sources.join(", ")}`;
}

function ProposalCard({ p, busy, onDecide, v3 }: { p: LearnProposal; busy: boolean; v3?: true; onDecide: (id: string, d: "accept" | "decline") => void }) {
  return (
    <Card>
      <p>
        <code>{p.claim}</code> {p.option && <Badge tone="warn">one option of several</Badge>}
      </p>
      <p className="cv-muted">Now: {p.current}</p>
      <p>
        <strong>Your wording:</strong> {p.value}
      </p>
      <p className="cv-muted">{proposalOrigin(p)}</p>
      {p.alsoUsedBy.length > 0 && <p className="cv-muted">Also printed by: {p.alsoUsedBy.join("; ")}. Their next CVs start from this wording too.</p>}
      <div className="ck-row">
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => window.confirm(v3 ? `Approve "${p.value}" for reuse with ${p.claim}?` :
            `Make "${p.value}" the first wording of ${p.claim}? This changes the bank.`) && onDecide(p.id, "accept")}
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
    <Page title="Learn from sent CVs" description={data?.v3 ? "Repeated edits from sent CVs. Accept to approve the exact Wording and citations for reuse." :
      "Claims you reworded the same way on two sent CVs. Accept to make your wording the Claim's first one, so later CVs start from it."}>
      <p>
        <a href={CV_BASE}>← All jobs</a>
      </p>
      {error && <Message tone="bad">{error}</Message>}
      {data?.done && <Message tone="good">{data.done}</Message>}
      {!data && !error && <p className="cv-muted">Loading…</p>}
      {data && !data.proposals.length && <EmptyState title="Nothing to learn yet">No Claim was reworded the same way on two sent CVs.</EmptyState>}
      {data?.proposals.map((p) => <ProposalCard key={p.id} p={p} busy={busy} v3={data.v3} onDecide={decide} />)}
    </Page>
  );
}
