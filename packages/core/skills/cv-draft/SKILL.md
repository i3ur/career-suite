---
name: cv-draft
description: Make the CV draft for a saved job: pick its lines from the bank, guided by the fit, run the review, and show the draft and what the review found. Use when the user says "make the CV", "draft a CV for <job>", or after job-fit or bank-wording when the user wants to go on with the application. Step 6 of the apply flow; cv-edit and cv-export come next.
---

# Make the CV

Make a CV draft for one saved job, run the review, and show the result. Code makes a skeleton (`draft new --skeleton`); you pick its lines from the whole bank, guided by the fit, as approved wordings word for word; then the writer drafts the headline, descriptor and Professional Summary, and a second model call edits the Summary.

Run commands from career-suite: `npm run --silent cv|jobs|bank -- <command>`; with no command, each prints its usage.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Bank v3

Use the [v3 CV workflow](../../../../apps/cv/README.md#bank-v3). Run `jobs show` and refresh a stale Fit before new selection. Ask about relocation as usual. A job uses its posting and evidence. For a generic target, use the Setup that matches the target or the one the person named. If there is no match, prepare a Setup preview for that target.

For a job, run `cv draft new <JOB-id> --skeleton --json`. Read `claims` for context fields and `availableWordings` for exact approved text and its complete citation list. Shortlist across the eligible bank, guided by the Fit. Keep the approved text and every citation when adding a line. Propose new text in a separate `cv wording preview`. Ask the user to confirm the exact text and evidence before approval. Ask before resolving ambiguous Role placement. Use `draft show --edit` and `draft save --file` for the edits. Run `draft summary --revision N` and `review --revision N`. The output Draft view gives the next step. Skip the v2 Claim-only and bank Wording instructions below.

## Steps

1. **Find the job.** Run `jobs list --json` and match the user's words to a job's `id`, `title` and `company`. Ask only if the words fit more than one job (or none).
2. **Check the fit.** Run `jobs show <JOB-id> --json`.
   - No `fit`: the job was never checked. Say to run `job-fit` first, and stop.
   - `fit.stale: true`: the requirement list changed after the check. Say so, and offer `job-fit` again before the CV. Go on with the old fit only if the user says so.
3. **Look for a draft.** Run `cv draft show <JOB-id> --json`.
   - It fails with `status: 404` ("has no draft yet"): go to step 4.
   - A draft exists: show it short (step 7: headline, revision, `next.step`). If `fitChecked` is newer than `draft.fit`, say that the fit was checked again after this draft. Ask: go on with this draft (then hand over to `cv-edit`), or make a new one? A new one drops the old draft and all its edits. Make it only after the user's yes, with `--replace --revision N` using the revision you showed.
4. **Ask about relocation.** Every time, before `draft new`, ask: "Should this CV say that you will relocate for this job?" Yes → add `--relocation`. Do not decide this from the posting.
5. **Make the draft.**
   1. Run `cv draft new <JOB-id> --skeleton [--relocation] [--replace --revision N] --json`: the fixed parts only, marked `selection: agent`, so it may cite any CV-eligible Claim.
   2. Pick the lines: follow [SELECTION.md](SELECTION.md).
   3. Explain that the writer and editor run in sequence (two model calls), then run `cv draft summary <JOB-id> --json`: the summary writer writes the headline, descriptor and Summary from the posting, the fit, the bank and your lines. The editor refines the Summary from selected evidence. Both prompts live in `rules.md` in this folder.
6. **Run the review.** Say first that it takes about a minute (one Opus call). Run `cv review <JOB-id> --json`. It runs the code check and the faithfulness judge on the saved draft. The judge's prompt is `rules.md` in this folder.
7. **Show the result.** From the `review` output (the same view as `draft show`, with `next`):
   - A link to the CV file: a Markdown link with the absolute path `<data folder>/cvs/<draft.id>.md` (for example `cvs/CV-<job id without JOB->.md`; take the name from `draft.id`).
   - The draft, short: `draft.headline`, the `draft.summary` lines, the `draft.skills` lines, and for each role in `draft.roles` its `heading`, `dates` and `bullets` (text only). Skip roles with no bullets, or name them in one line.
   - Code-check findings, `review.code`: each with its `at` (the line) and `message`. Say that they block approval.
   - Judge flags, `review.judge`: each with its `at`, the `text` and the `reason`. Say that the user can fix them, or accept each one when approving.
   - `issues` with `level: "error"`, each with `at` and `message`. Warnings with code `wording-not-approved` too (step 8). Skip notes (`edited`) unless the user asks.
   - Claims you added beyond the fit, each with its reason (SELECTION.md step 6), and unapproved Claims you left out.
   - The next step: `next.step` and `next.reason`.
   Check that `review.revision` is the same as `draft.revision`. If not, the review is old: say so.
8. **Hand over.**
   - A cited Claim with a missing or changed wording (issue code `wording-not-approved`, or `claims[<id>].approved: false`): `bank-wording`, then `cv-edit` or a new review.
   - The user wants changes, or `next.step` is `fix`: `cv-edit`.
   - The user wants only a new headline and Summary: `cv draft summary <JOB-id> --revision <draft.revision> --json` writes them again as a new revision (other lines stay), then run the review again. It drops the user's own edits to the headline, descriptor and Summary: ask first if they edited them.
   - The user is happy and `next.step` is `approve`: `cv-export`. Approval is the user's; that skill asks for it.
   - A critique only when the user asks for one: `cv-critique`.

## Rules

- Never edit files in `cvs/` of the data folder. A hook blocks Edit and Write there; never write them from Bash either. Changes go through `cv-edit` (`draft show --edit` and `draft save`).
- Never approve, and never pass `--confirmed-by-user`. Approval is in `cv-export`, after the user's yes in chat.
- Do not invent facts. A missing fact is a Claim in the bank, from the user's own words, not a CV line.
- Never use `--replace` without the user's yes.
- Do not commit in the data folder unless the user asks.
