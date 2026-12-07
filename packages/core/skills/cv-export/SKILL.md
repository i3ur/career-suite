---
name: cv-export
description: Ask the user to approve a job's reviewed CV draft, save that revision, and export it as PDF and DOCX. Use when the user is happy with the CV, wants to approve it, or wants the PDF or DOCX file. Step 8 of the apply flow; cv-edit comes before it.
---

# Approve and export the CV

Ask the user to approve the reviewed CV draft, save the approved revision, and export it as PDF and DOCX. Approval is the user's decision. You only ask, and run `approve` after the user's yes in chat.

The user is not a native English speaker. Use plain, short sentences.

Run all commands from career-suite:

```
npm run --silent jobs -- list --json
npm run --silent cv -- draft show <JOB-id> --json
npm run --silent cv -- approve <JOB-id> --revision N [--accept AT,…] --confirmed-by-user --json
npm run --silent cv -- templates --json
npm run --silent cv -- export <JOB-id> [--template T] --json
npm run --silent cv -- file <JOB-id> pdf --json
npm run --silent cv -- file <JOB-id> docx --json
npm run --silent cv -- version-file <JOB-id> <N> pdf --json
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
2. **Read the next step.** Run `cv draft show <JOB-id> --json`. It fails with `status: 404` ("has no draft yet"): say so and hand over to `cv-draft`. Otherwise read `next.step`:
   - `approve`: go to step 3.
   - `review` or `fix`: say why (`next.reason`), and hand over to `cv-edit`. Do not approve.
   - `export`: the current revision is approved but not exported. Go to step 6.
   - `sent`: the current revision is approved and exported. Go to step 7 for the files. Marking it sent is not this skill's step (see step 8).
   - `done`: this revision was sent already (`next.reason` says when). The files of the sent revision: `version-file <JOB-id> <N> pdf --json` and `… docx --json`, with N = `draft.revision`. Give them as in step 7, and stop.
3. **Show what the user approves.**
   - The revision: `draft.revision`. A link to the CV file: `<data folder>/cvs/<draft.id>.md` (a Markdown link with the absolute path).
   - The review: `review.revision` and `review.result`. Check that `review.revision` is the same as `draft.revision`; if not, the review is old: hand over to `cv-edit` for a new review.
   - Each judge flag in `review.judge`: its `at`, the `text` and the `reason`.
   - `issues` with `level: "error"`, each with `at` and `message`. Approval fails while they are there: hand over to `cv-edit`.
4. **Ask.** Ask: "Approve revision N?" (N = `draft.revision`). If there are judge flags, ask for each one: accept it, or fix it first?
   - The user wants to fix a flag, or change anything: hand over to `cv-edit`. Do not approve.
   - Approval needs every judge flag accepted. Do not accept a flag for the user.
5. **Approve.** Only after the user's yes in chat for this revision number, run:
   `cv approve <JOB-id> --revision N [--accept AT,…] --confirmed-by-user --json`
   - `--accept` takes the `at` of each flag the user accepted, comma-separated exactly as the review gives it (for example `--accept summary.0,role.ROLE-ACME-2020.1`). Leave it out when there are no flags.
   - A yes for one revision never counts for another. If the draft changed after the yes (`draft.revision` is new), show it again and ask again.
   - Never pass `--confirmed-by-user` without that yes.
   - It fails with `status: 409`: show `error`. "The draft changed since this page loaded it": someone saved meanwhile; run `draft show` again and go back to step 3. A code finding, an open judge flag or a draft error: hand over to `cv-edit`.
   - Approved: the output says `Approved revision N`, and `next.step` is `export`.
6. **Export.** Run `cv export <JOB-id> --json`. It uses the default template. Do not ask about templates. Only if the user names another template: run `cv templates --json`, and pass its `id` with `--template`.
   - It takes up to a minute or two (the renderer starts LibreOffice).
   - It fails: show `error` word for word. "The CV renderer isn't set up": the user runs `uv sync` in `tools/cv-render` of career-suite. "Approve revision N first": go back to step 2. Status 422 is the renderer's own check (layout, words, fonts): show the reasons and ask the user what to do.
   - Exported: the output says `Exported revision N with <template>`, and `export.revision` is `draft.revision`.
   - A job CV is also copied into its application folder: `export.application` and `export.copied` name the folder and files (`applications/<folder>/<name>`). A name with `_rN` means a file of that name was already there (a sent CV, or one the user made), and the export kept it. No folder found: the output says so; nothing is copied, and that is fine.
7. **Give the files.** Run `cv file <JOB-id> pdf --json` and `cv file <JOB-id> docx --json`. Give both `path` values as Markdown links with the absolute path. Say that `name` is the file name to use when sending. When the export copied the files, also give the copies in `applications/<folder>/` as links: they already have that name. Ask the user to open the PDF and look at it.
   - The files are the last export. Check that `export.revision` (in `draft show --json`) is `draft.revision`; if not, the files are an older revision: export again (step 6).
8. **Next.**
   - A cover letter, if the job needs one: step 9 of `apply`, the `letter` skill.
   - Then the user submits the application on the employer's site. Never do it yourself.
   - When the user says it was sent: step 11 of `apply`, the `mark-sent` skill. Do not run `cv sent` from this skill.

## Rules

- Approvals are the user's only. Never approve, and never accept a judge flag, without the user's yes in chat for this revision.
- Never write an `approved` field by hand, and never write files in `cvs/` or `cvs/versions/`.
- Never edit files in `cvs/` of the data folder. A hook blocks Edit and Write there; never write them from Bash either. Changes go through `cv-edit`.
- Export never runs a critique. A critique runs only when the user asks (`cv-critique`), and is never part of approve or export.
- Do not run `cv sent` here.
- Do not commit in the data folder unless the user asks.
