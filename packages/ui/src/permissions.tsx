import type { v3 } from "@career/core";
import { Section } from "./layout.tsx";
import { Button } from "./button.tsx";

export function PermissionPanel({ review, indices, choose, cancel }: {
  review: v3.PermissionReview;
  indices: number[];
  choose: (indices: number[]) => void;
  cancel: () => void;
}) {
  return <Section title="Allow once for this check">
  <p>Unchecked details stay local. A gap means there is insufficient available evidence.</p>
  {review.choices.map((choice, i) => <p key={i}><label>
    <input type="checkbox" checked={indices.includes(i)} onChange={e => choose(e.target.checked ? [...indices, i] : indices.filter(n => n !== i))} />
    {choice.suggested && <strong> Suggested · </strong>}{choice.audience} · {choice.purpose}<br />
    {choice.citation.id} · {choice.citation.path} · {String(choice.value)}<br />{choice.instructions}
  </label></p>)}
  <Button onClick={cancel}>Cancel</Button>
</Section>;
}
