# Evidence beyond the fit

This file is for drafts made from the fit by code. A draft with `selection: "agent"` (made by the cv-draft skill) may cite every fact already: add the line directly; `claim add` refuses it.

The fit check picks the evidence a job's CV may cite, and it can leave out something relevant. The user may add it to this CV on purpose: it is stored in the draft (`added`), the fit file stays as it is, and a new fit check keeps it.

## Add evidence

1. Find it in `draft show <JOB-id> --json`: `availableWordings` has the approved texts with their `claims`, and `claims[<citation>].allowed` says whether this draft may cite one yet.
2. Show each fact and its text and ask: "Add <citation> to this CV?" One question may name several.
3. After the user's yes in chat, for each one they agreed to: `claim add <JOB-id> <citation> --revision N --confirmed-by-user --json`, with the `draft.revision` you just read. Each makes a new revision and no line.
4. Make a new edit file and add the line that cites it (SKILL.md steps 3–6).

`claim add` refuses a fact no approved Wording cites (hand over to `bank-wording`) and an unknown citation. A fact not in the bank at all needs `bank-claim` first, from the user's own words.

## Kept evidence

A fact the draft cites that a new fit check left out gives a `not-in-fit` finding, and the review blocks on it. Name each one and ask if it stays. Yes: `claim add` as above. No: delete its lines.

## Take one back

`claim remove <JOB-id> <citation> --revision N --json`. Lines that cite it stay, with a finding, until you delete them.

The CV app's page does the same under "Evidence beyond the fit".
