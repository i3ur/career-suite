---
name: cv-draft
description: Make the CV draft for a saved job from its fit, run the review, and show the draft and what the review found. Use when the user says "make the CV", "draft a CV for <job>", or after job-fit or bank-wording when the user wants to go on with the application. Step 6 of the apply flow; cv-edit and cv-export come next.
---

# Make the CV

Make a CV draft for one saved job, run the review, and show the result. The draft is made by `draft new`, not by you: code places the fit's Claims, then the summary writer (one model call) writes the headline, descriptor and Professional Summary from the posting, the fit and every approved Claim. Do not write CV lines yourself.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run all commands from career-suite:

```
npm run --silent jobs -- list --json
npm run --silent jobs -- show <JOB-id> --json
npm run --silent cv -- draft show <JOB-id> --json
npm run --silent cv -- draft new <JOB-id> [--relocation] [--replace] --json
npm run --silent cv -- draft summary <JOB-id> [--revision N] --json
npm run --silent cv -- review <JOB-id> --json
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes. The step skills do this check too; once it is `ok` here, they can skip it.

## Steps

1. **Find the job.** Run `jobs list --json` and match the user's words to a job's `id`, `title` and `company`. Ask only if the words fit more than one job (or none).
2. **Check the fit.** Run `jobs show <JOB-id> --json`.
   - No `fit`: the job was never checked. Say to run `job-fit` first, and stop.
   - `fit.stale: true`: the requirement list changed after the check. Say so, and offer `job-fit` again before the CV. Go on with the old fit only if the user says so.
3. **Look for a draft.** Run `cv draft show <JOB-id> --json`.
   - It fails with `status: 404` ("has no draft yet"): go to step 4.
   - A draft exists: show it short (step 7: headline, revision, `next.step`). If `fitChecked` is newer than `draft.fit`, say that the fit was checked again after this draft. Ask: go on with this draft (then hand over to `cv-edit`), or make a new one? A new one drops the old draft and all its edits. Make it only after the user's yes, with `--replace`.
4. **Ask about relocation.** Every time, before `draft new`, ask: "Should this CV say that you will relocate for this job?" Yes → add `--relocation`. Do not decide this from the posting.
5. **Make the draft.** Say first that it takes about a minute (one Opus call for the Summary). Run `cv draft new <JOB-id> [--relocation] [--replace] --json`. Code places the fit's allowed Claims; the summary writer writes the headline, descriptor and Summary. A Summary sentence may cite any approved, CV-eligible Claim, not only the fit's; the review judge checks each one. The writer's prompt is `rules.md` in this folder ("## Summary writer instructions").
6. **Run the review.** Say first that it takes about a minute (one Opus call). Run `cv review <JOB-id> --json`. It runs the code check and the faithfulness judge on the saved draft. The judge's prompt is `rules.md` in this folder.
7. **Show the result.** From the `review` output (the same view as `draft show`, with `next`):
   - A link to the CV file: a Markdown link with the absolute path `<data folder>/cvs/<draft.id>.md` (for example `cvs/CV-<job id without JOB->.md`; take the name from `draft.id`).
   - The draft, short: `draft.headline`, the `draft.summary` lines, the `draft.skills` lines, and for each role in `draft.roles` its `heading`, `dates` and `bullets` (text only). Skip roles with no bullets, or name them in one line.
   - Code-check findings, `review.code`: each with its `at` (the line) and `message`. Say that they block approval.
   - Judge flags, `review.judge`: each with its `at`, the `text` and the `reason`. Say that the user can fix them, or accept each one when approving.
   - `issues` with `level: "error"`, each with `at` and `message`. Warnings with code `wording-not-approved` too (step 8). Skip notes (`edited`) unless the user asks.
   - Allowed Claims not used, `unused`: the count; the ids if there are five or fewer.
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
