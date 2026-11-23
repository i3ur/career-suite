---
name: cv-edit
description: Change a job's CV draft the way the user asks, save it, and run the review again until the user is happy. Use when the user wants changes to a CV draft, wants to fix review findings (code findings or judge flags), or after cv-draft when the user wants to go on with the draft. Step 7 of the apply flow; cv-export comes next.
---

# Edit the CV

Change a saved CV draft the way the user asks, save it, and review it again. Repeat until the user is happy. You change only an edit file in a scratch folder; `draft save` checks it and writes the draft. Never touch the draft files.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run all commands from career-suite:

```
npm run --silent jobs -- list --json
npm run --silent cv -- draft show <JOB-id> --json
npm run --silent cv -- draft show <JOB-id> --edit > <scratch>/edit-<JOB-id>.json
npm run --silent bank -- show <CLM-id>
npm run --silent cv -- draft save <JOB-id> --file <scratch>/edit-<JOB-id>.json --json
npm run --silent cv -- review <JOB-id> --json
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes. The step skills do this check too; once it is `ok` here, they can skip it.

## The edit file

`draft show <JOB-id> --edit` prints the draft as the body `draft save` takes back:

```
{
  "revision": 4,
  "draft": {
    "headline": "…",
    "descriptor": "…",
    "header": [ <line>, … ],
    "summary": [ <line>, … ],
    "skills": [ <line>, … ],
    "roles": { "ROLE-…": [ <line>, … ], … },
    "education": [ <line>, … ],
    "languages": [ <line>, … ]
  }
}
```

A line is `{ "text": "…", "claims": ["CLM-…", …] }`: the printed text and the Claims it cites. `roles` holds each role's bullets by role id.

- You may change, move, delete or add lines, and change `headline` and `descriptor`.
- Keep every role id in `roles`. A role left out loses all its bullets. You cannot add a role or change a role's heading or dates.
- A new line may cite only Claims this job allows: `claims[<id>].allowed` is true in `draft show --json`. The ids in `unused` are allowed Claims no line cites yet.
- `draft save` refuses: an empty line (delete it instead), a line over 600 characters, a line that starts with `#` or `- `, an HTML comment, an empty `header`, a headline over 160 characters or with Markdown, and a line citing a Claim the job does not allow.

## Steps

1. **Find the job and the draft.** Run `jobs list --json` and match the user's words to a job's `id`, `title` and `company`. Ask only if the words fit more than one job (or none). Run `cv draft show <JOB-id> --json`.
   - It fails with `status: 404` ("has no draft yet"): say so and hand over to `cv-draft`.
   - Keep the `review` from this output: step 7 compares the new review with it.
2. **Get the changes.** The user says what to change, in their own words. One message may hold several changes; take them all. If a change is not clear, ask about the fact, not the English.
3. **Make the edit file.** Run `cv draft show <JOB-id> --edit > <scratch>/edit-<JOB-id>.json`. `<scratch>` is your scratch folder or a temp folder (`mktemp -d`). Never put it in the data folder.
4. **Change the edit file.** Change only that file, only as the user asked.
   - Keep each line's Claim ids. A line you reword still cites the same Claims.
   - Take the words from the cited Claims: their wordings are in `claims[<id>].wordings` (`draft show --json`); the `statement` and the rest are in `bank show <CLM-id>`. An approved wording, word for word, is the safest line.
   - Never add a fact that no cited Claim has: no new tool, number, employer, title or scope word. A new fact needs a new Claim first, from the user's own words (step 4 of `apply`). Say so, and do not write the line.
   - The user wants to change a Claim's wording in the bank, for every CV and not only this one: hand over to `bank-wording`.
5. **Show the change before saving.** By section, each changed line as old → new. Name deleted, moved and added lines too, with the Claims a new line cites. Ask only if a change is not what the user said.
6. **Save.** Run `cv draft save <JOB-id> --file <scratch>/edit-<JOB-id>.json --json`. Several changes from one message go in one save.
   - Saved: the output is the new draft view with `next`. Say the new `draft.revision`. Show `issues` with `level: "error"` and warnings with code `wording-not-approved` or `no-claim`, each with `at` and `message`. Skip notes (`edited`) unless the user asks.
   - It fails with `status: 409` ("The draft changed since this page loaded it."): someone saved meanwhile (the CV app's page, or another session). Do not pass `--revision` to force it. Run `draft show --json` again, tell the user, make a new edit file (step 3) and redo the change on the new revision.
   - It fails with `status: 400`: show `error`. Fix the edit file and save again; if the fix changes what the user asked for, ask first.
7. **Review when the user is ready.** After each save, ask: "Is the draft ready for review, or more changes first?"
   - More changes: back to step 2.
   - Ready: say first that the review takes about a minute (one Opus call). Run `cv review <JOB-id> --json`. Show the result as `cv-draft` does (step 7 there): code findings in `review.code` (`at`, `message`; they block approval), judge flags in `review.judge` (`at`, `text`, `reason`), errors in `issues`, `unused`, and `next.step` with `next.reason`. Check that `review.revision` is the same as `draft.revision`.
   - Say which findings of the last review (step 1) are gone, by `at` and text.
8. **Fix the findings.**
   - Code findings: propose a fix for each, then do it as steps 3–6 after the user's yes.
   - Judge flags: propose a fix, or say that the user can accept each flag when approving (in `cv-export`).
9. **Offer a critique.** After a review with no code finding, ask: "Do you want to run a critique?" Yes: `cv-critique`. No: go on. Never run a critique without that yes. It is never part of review, approve or export.
10. **Repeat until the user is happy.** When the user says the draft is good, hand over to `cv-export`. Approval is the user's; that skill asks for it.

## Rules

- Never edit files in `cvs/` of the data folder. A hook blocks Edit and Write there; never write them from Bash either. Changes go only through `draft save`.
- Never approve, and never pass `--confirmed-by-user`. Approval is in `cv-export`, after the user's yes in chat.
- Do not invent facts. A missing fact is a Claim in the bank, from the user's own words, not a CV line.
- Never run `draft new --replace` here. It drops the draft and all its edits; it belongs to `cv-draft`, after the user's yes.
- Do not commit in the data folder unless the user asks.
