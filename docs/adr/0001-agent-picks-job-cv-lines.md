# 0001: The agent picks a job CV's lines from the whole bank

Date: 2026-12-09. Status: accepted.

## Context

`cv draft new` placed a job CV's lines in code (`buildDraft`): only the Claims the fit cites on strong or partial lines, put into sections by id prefix and tags. The fit model cites few Claims per requirement, so relevant Claims were missing from drafts, and the placement put some Claims in the wrong sections. The allowed set (the Claims a draft may cite) was the fit's Claims plus `claim add`, so missing Claims could only come back one at a time on the user's say-so.

## Decision

For job CVs made by the agent (the cv-draft skill):

- `cv draft new --skeleton` writes only the fixed parts (header, education, languages, role headings and dates) and marks the draft `selection: agent`.
- The agent picks the lines (bullets, Skills, Projects, Earlier roles) from the whole bank, guided by the fit. It shortlists from the skeleton's view, which holds the text of every Claim the draft may cite, and confirms each pick in the bank. Lines are approved wordings, word for word; Skills lines name the technologies and practices in the cited Claims' wordings, under a fixed list of headings. Rules: `packages/core/skills/cv-draft/SELECTION.md`.
- A `selection: agent` draft may cite any CV-eligible Claim (`agentAllowed`), with relocation only when asked. `claim add`, `not-in-fit`, `unused` and `addable` do not apply to it.
- The summary writer runs after the lines (`cv draft summary`), and the review judge checks every line as before.

## Consequences

- The website, generic CVs (`SETUP-*`) and drafts made without `--skeleton` keep code placement and the fit's allowed set. An agent draft opened on the website shows every CV-eligible Claim in its line picker.
- Selection varies between runs and has no hash-tested prompt. If it turns out good and stable, it can move into a model call in code.
- Amended 2026-12-23: the bank no longer marks Claims as CV-eligible ([ADR 0002](0002-bank-stores-facts-not-use.md)), so an agent draft may cite every fact, and a new experience or project line must be an approved Wording. `buildDraft` and `agentAllowed` are now `build` and `plan` in `apps/cv/src/v3/draft.ts`.
- Amended 2026-12-10: the first trial used a hand-made claim catalog and tag vocabulary in the data folder. They drifted from the bank, added a third tag system next to `role_tags`, and the fit check did not use them. The view holds the same Claims in full (about 80 KB), so the catalog and tags were dropped instead of moved into the Claim files.
