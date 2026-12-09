# Claims beyond the fit

This file is for drafts made from the fit by code. A draft with `selection: "agent"` (made by the cv-draft skill) may cite any CV-eligible Claim already: add the line directly; `claim add` refuses it.

The fit check picks the Claims a job's CV may cite, and it can leave out a relevant, approved Claim. The user may add one to this CV on purpose: it is stored in the draft (`added` in its front matter), the fit file stays as it is, and a new fit check keeps it.

## Add a Claim

1. Find it: `draft show <JOB-id> --json` → `addable` (approved, CV-eligible Claims this draft cannot cite yet, with their text), or `npm run --silent bank -- show <CLM-id>`.
2. Show each Claim's id and text and ask: "Add <CLM-id> to this CV?" One question may name several.
3. After the user's yes in chat, for each Claim they agreed to: `claim add <JOB-id> <CLM-id> --revision N --confirmed-by-user --json`, with the `draft.revision` you just read. Each makes a new revision and no line.
4. Make a new edit file and add the line that cites it (SKILL.md steps 3–6).

`claim add` refuses a Claim with no approved wording (hand over to `bank-wording`), one that may not print on a CV, and an unknown id. A fact not in the bank at all needs `bank-claim` first, from the user's own words.

## Kept Claims

A Claim the saved draft cites that a new fit check left out stays citable: `claims[<id>].kept` is true, `issues` has a `not-in-fit` warning, and the review flags it as a code finding. Name each one and ask if it stays. Yes: `claim add` as above. No: delete its lines.

## Take one back

`claim remove <JOB-id> <CLM-id> --revision N --json`. Lines that cite it stay, with a warning, until you delete them.

The CV app's page does the same under "Claims beyond the fit".
