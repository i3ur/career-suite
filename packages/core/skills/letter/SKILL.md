---
name: letter
description: Write a cover letter for a saved job: ask the user why they want this job, save it in their words as the motivation, draft the letter from it and the job's fit, review it, edit it with the user, ask the user to approve it, and export it as PDF and DOCX. Use when the user wants a cover letter, says why they want a job, or after cv-export when the job needs a letter. Step 9 of the apply flow; mark-sent comes after the user sends the application.
---

# Write the cover letter

A letter is for a saved job whose fit was checked. It starts from the user's motivation: why they want this job, in their own words. Then the writer (one model call) drafts the letter from the motivation and the Claims the job's fit allows. Every paragraph cites what it uses: the motivation (`MOT-…`) and/or Claims (`CLM-…`). Review, edit, approve and export work as for a CV.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run all commands from career-suite:

```
npm run --silent jobs -- list --json
npm run --silent cv -- letter show <JOB-id> --json
npm run --silent cv -- motivations --json
npm run --silent cv -- motivation save <JOB-id> --file <scratch>/motivation-<JOB-id>.md --json
npm run --silent cv -- draft show <JOB-id> --json
npm run --silent cv -- letter new <JOB-id> [--relocation] [--replace] --json
npm run --silent cv -- letter review <JOB-id> --json
npm run --silent cv -- letter show <JOB-id> --edit > <scratch>/letter-<JOB-id>.json
npm run --silent cv -- letter save <JOB-id> --file <scratch>/letter-<JOB-id>.json --json
npm run --silent cv -- letter approve <JOB-id> --revision N [--accept AT,…] --confirmed-by-user --json
npm run --silent cv -- letter export <JOB-id> --json
npm run --silent cv -- letter file <JOB-id> pdf --json
npm run --silent cv -- letter file <JOB-id> docx --json
npm run --silent bank -- show <CLM-id>
```

`<scratch>` is your scratch folder or a temp folder (`mktemp -d`). Never put it in the data folder.

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes. The step skills do this check too; once it is `ok` here, they can skip it.

## Steps

1. **Find the job.** Run `jobs list --json` and match the user's words to a job's `id`, `title` and `company`. Ask only if the words fit more than one job (or none).
2. **Is a letter needed?** If the user has not said yet, read the posting (the `# Original posting` part of `<data folder>/jobs/<JOB-id>.md`) and say in one line if it asks for a cover letter, or says nothing about one. Ask: "Do you want a cover letter for this job?" No: stop here, and say the next step is to submit the application (then `mark-sent`). The user decides; never skip a letter on your own.
3. **Read the next step.** Run `cv letter show <JOB-id> --json` and read `next.step`:
   - `check`: the job's fit is not checked. Hand over to `job-fit`.
   - `motivation`: no motivation yet. Go to step 4.
   - `draft`: a motivation, no letter. Show the motivation (`motivation.text`) and ask if it is still right. Yes: step 6. Changes: step 4.
   - `review`, `fix`: a letter exists. Go to step 8 (show it), then edit or review.
   - `approve`: go to step 11.
   - `export`: go to step 13.
   - `sent`: the letter is exported. Give the files (step 14). Marking it sent is `mark-sent`.
   - `done`: this revision was sent already (`next.reason` says when). Say so and stop.
4. **Ask for the motivation.** First run `cv motivations --json`. If one is for the same company (`company`) or a similar job (`title`), show its `text` and say the user can reuse parts of it. Then ask these questions in one message:
   - Why this company? What do you know and like about it: the product, the people, the mission?
   - Why this job? What in the role fits you?
   - What do you want to do or learn there?

   The user answers in their own words. A short answer is fine. If an answer is not clear, ask about the fact again.
5. **Write and save the motivation.** Write the user's answers into `<scratch>/motivation-<JOB-id>.md` as plain text, one short paragraph per question.
   - Keep the user's words and reasons. You may fix spelling and grammar and join sentences.
   - Never add a reason, feeling, plan, or fact about the company or the job that the user did not say. Not from the posting, not from the web, not from the bank.
   - No HTML comments and no `---` lines. Under 6000 characters.

   Show the text and ask: "Save this as your motivation?" Only on yes, run `cv motivation save <JOB-id> --file <scratch>/motivation-<JOB-id>.md --json`. Changes: change the text and ask again. It is saved in `motivations/MOT-<job>.md` of the data folder.
   - The letter cites the motivation, and the judge checks every sentence against it. A reason that is not in the motivation is flagged. So all reasons must be here.
6. **Relocation.** Run `cv draft show <JOB-id> --json`. If the job has a CV draft, read `draft.relocation` and say: "Your CV for this job says you will relocate" (or "does not say"). "The letter header does the same. OK?" No CV draft: ask "Should the letter say that you will relocate for this job?" Yes → add `--relocation`. Do not decide this from the posting.
7. **Draft and review.** Say first that this takes one to two minutes (two Opus calls). Run `cv letter new <JOB-id> [--relocation] --json`, then at once `cv letter review <JOB-id> --json`.
   - The job has a letter already (`status: 409`, "already has a letter"): show the current letter (step 8). Ask: "Draft a new letter? Your edits to the old one are lost." Only on yes, run `letter new` again with `--replace`.
   - It fails with "Write your motivation for this job first": back to step 4.
8. **Show the letter.** From `letter show --json` (or the review's output):
   - The revision: `letter.revision`. A link to the letter file: `<data folder>/letters/<letter.id>.md` (a Markdown link with the absolute path).
   - The letter's text, paragraph by paragraph (`letter.body`), each with its sources (`claims`: `MOT-…` and `CLM-…`). The header (`letter.header`) in one line.
   - Code findings: `review.code` (`at`, `message`). They block approval. `issues` holds the same check for the saved letter, live.
   - Judge flags: `review.judge` (`at`, `text`, `reason`). The judge reads each paragraph against the motivation and the Claims it cites.
   - Check that `review.revision` is the same as `letter.revision`; if not, the review is old.
   - Stale sources: if `letter.motivation` is older than `motivation.edited`, the motivation changed after the draft. If `letter.fit` is older than `fitChecked`, the fit was checked again. Say so, and ask if the user wants a new draft (step 7 with `--replace`).
   - `next.step` with `next.reason`.
9. **Edit.** The user says what to change. Run `cv letter show <JOB-id> --edit > <scratch>/letter-<JOB-id>.json`. It holds `{ "revision": N, "letter": { "header": [ <line>, … ], "body": [ <line>, … ] } }`. A line is `{ "text": "…", "claims": ["MOT-…", "CLM-…"] }`. In `body`, a line is one paragraph; the greeting ("Dear … team,"), "Best regards," and the name are lines too.
   - Change only that file, only as the user asked. Show each change as old → new before saving.
   - A paragraph keeps the sources it uses. A paragraph with a new fact needs a source that has it: the motivation (only this job's `MOT-…`) or a Claim the job allows (`claims[<id>].allowed` is true in `letter show --json`). Claim text: `claims[<id>].wordings`, or `bank show <CLM-id>`.
   - A new reason for wanting the job belongs in the motivation first (step 5), in the user's words. Then the paragraph may cite it.
   - Never add a fact no source has. A missing fact about the user's work is a Claim in the bank (step 4 of `apply`), not a letter line.
   - Save: `cv letter save <JOB-id> --file <scratch>/letter-<JOB-id>.json --json`. Say the new `letter.revision`, and show `issues`.
   - `status: 409` ("The letter changed since this page loaded it."): someone saved meanwhile. Do not pass `--revision` to force it. Run `letter show` again, tell the user, and redo the change on a new edit file.
   - `status: 400`: show `error` (an empty line, a line over 2000 characters, a line that starts with `#`, a source that is not `CLM-…` or `MOT-…`, a Claim the letter may not cite). Fix the file and save again; if the fix changes what the user asked for, ask first.
10. **Review when the user is ready.** After each save, ask: "Is the letter ready for review, or more changes first?" Ready: say it takes about a minute, run `cv letter review <JOB-id> --json`, and show it as in step 8. Say which findings of the last review are gone. For each finding, propose a fix (step 9 after the user's yes), or say that the user can accept a judge flag when approving. Code findings cannot be accepted. Repeat until the user is happy.
11. **Ask for approval.** When `next.step` is `approve`: show the revision, the file link and each judge flag (`at`, `text`, `reason`). Ask: "Approve letter revision N?" If there are judge flags, ask for each one: accept it, or fix it first?
    - The user wants a fix or a change: back to step 9.
    - Approval needs every judge flag accepted. Do not accept a flag for the user.
12. **Approve.** Only after the user's yes in chat for this revision number, run:
    `cv letter approve <JOB-id> --revision N [--accept AT,…] --confirmed-by-user --json`
    - `--accept` takes the `at` of each flag the user accepted, comma-separated as the review gives it (for example `--accept body.2`). Leave it out when there are no flags.
    - A yes for one revision never counts for another. If the letter changed after the yes, show it again and ask again.
    - Never pass `--confirmed-by-user` without that yes.
    - It fails with `status: 409`: show `error`. A changed letter: run `letter show` again and go back to step 11. A code finding or an open judge flag: back to step 9.
13. **Export.** Run `cv letter export <JOB-id> --json`. It takes up to a minute or two (the renderer starts LibreOffice).
    - It fails: show `error` word for word. "The CV renderer isn't set up": the user runs `uv sync` in `tools/cv-render` of career-suite. "Approve revision N first": back to step 3. Status 422 is the renderer's own check: show the reasons and ask the user what to do.
14. **Give the files.** Run `cv letter file <JOB-id> pdf --json` and `cv letter file <JOB-id> docx --json`. Give both `path` values as Markdown links with the absolute path. Say that `name` is the file name to use when sending. The export also copies both files into the job's application folder (`export.application`, `export.copied`), as for a CV; give those links too. Ask the user to open the PDF and look at it. Check that `export.revision` is `letter.revision`; if not, export again (step 13).
15. **Next.** The user submits the application, with the CV and the letter, on the employer's site. Never do it yourself. When the user says it was sent: `mark-sent`. Do not run `letter sent` from this skill.

## Rules

- The motivation is the user's words. Never invent a reason, feeling or fact about the company, and never save a motivation without the user's yes.
- Approvals are the user's only. Never approve, and never accept a judge flag, without the user's yes in chat for this revision. Never write an `approved` field by hand.
- Never edit files in the letters folder (`letters/`) or `motivations/` of the data folder. A hook blocks Edit and Write there; never write them from Bash either. Changes go only through `letter save` and `motivation save`.
- Never run `letter new --replace` without the user's yes: it drops the letter and all its edits.
- Do not run `letter sent` here; that is `mark-sent`.
- Do not commit in the data folder unless the user asks.
