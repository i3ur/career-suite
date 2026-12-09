# 0001: The agent picks a job CV's lines from the whole bank

Date: 2026-12-09. Status: accepted.

## Context

`cv draft new` placed a job CV's lines in code (`buildDraft`): only the Claims the fit cites on strong or partial lines, put into sections by id prefix and tags. The fit model cites few Claims per requirement, so relevant Claims were missing from drafts, and the placement put some Claims in the wrong sections. The allowed set (the Claims a draft may cite) was the fit's Claims plus `claim add`, so missing Claims could only come back one at a time on the user's say-so.

## Decision

For job CVs made by the agent (the cv-draft skill):

- `cv draft new --skeleton` writes only the fixed parts (header, education, languages, role headings and dates) and marks the draft `selection: agent`.
- The agent picks the lines (bullets, Skills, Projects, Earlier roles) from the whole bank, guided by the fit. It shortlists with the data folder's `tag-vocabulary.md` and `claim-catalog.md`, and confirms each pick in the bank. Lines are approved wordings, word for word; Skills lines are vocabulary tags citing the Claims that show them. Rules: `packages/core/skills/cv-draft/SELECTION.md`.
- A `selection: agent` draft may cite any CV-eligible Claim (`agentAllowed`), with relocation only when asked. `claim add`, `not-in-fit`, `unused` and `addable` do not apply to it.
- The summary writer runs after the lines (`cv draft summary`), and the review judge checks every line as before.

## Consequences

- The website, generic CVs (`SETUP-*`) and drafts made without `--skeleton` keep code placement and the fit's allowed set. An agent draft opened on the website shows every CV-eligible Claim in its line picker.
- Selection varies between runs and has no hash-tested prompt. If it turns out good and stable, it can move into a model call in code.
- The catalog and vocabulary are hand-made files in the data folder and can drift from the bank. The skill compares the catalog's Claim count with the bank's and falls back to the bank when they differ. Moving tags into the Claim files would remove the drift.
