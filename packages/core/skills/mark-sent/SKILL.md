---
name: mark-sent
description: Mark a job's CV and cover letter as sent after the user submitted the application, keep the files that were sent, and link them to the application folder. Use only when the user says they sent an application ("I sent it", "I applied to …"). Step 11 of the apply flow; cv-learn may come after it.
---

# Mark the application as sent

The user submitted the application on the employer's site. Mark the CV, and the letter if there is one, as sent: the exact files that went out are kept beside their approved version, and the PDFs are copied into the application folder. Marking sent is the user's decision. You only ask, and run the commands after the user's yes in chat.

The user is not a native English speaker. Use plain, short sentences.

Run all commands from career-suite:

```
npm run --silent jobs -- list --json
npm run --silent cv -- draft show <JOB-id> --json
npm run --silent cv -- letter show <JOB-id> --json
npm run --silent cv -- applications --json
npm run --silent cv -- sent <JOB-id> --revision N --application <folder> --confirmed-by-user --json
npm run --silent cv -- letter sent <JOB-id> --revision M --application <folder> --confirmed-by-user --json
npm run --silent cv -- learn --json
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
2. **Read the CV and the letter.** Run `cv draft show <JOB-id> --json` and `cv letter show <JOB-id> --json`, and read `next.step` of each:
   - `sent`: the current revision is approved and exported. It can be marked sent.
   - `done`: this revision was marked sent already (`next.reason` says when). Say so; nothing to do for it.
   - CV: `cv draft show` fails with `status: 404`: the job has no CV draft. Say so and stop; ask how the user made the CV they sent.
   - Letter: `letter` is missing (`next.step` is `check`, `motivation` or `draft`): there is no letter. Ask: "Did you send a cover letter?" No: mark the CV only. Yes: the letter was not made here; say so, and mark the CV only.
   - Any other step (`review`, `fix`, `approve`, `export`): that revision is not approved and exported, so the file the user sent is not the current revision. Say `next.reason`. Ask which file the user sent. Hand over to `cv-export` or `letter` only if the user wants to finish it now; never approve or export here.
3. **Find the application folder.** Run `cv applications --json`. The job description file is in `applications/<folder>/job/` (from `job-create-jd`). Pick the folder that has this job's JD file there; else the one whose name matches the company (lower case, words joined by hyphens). Several fit, or none: show the list and ask. No folder fits at all: ask if the user wants to mark it sent without a folder (the files are still kept beside the version).
4. **Ask once.** Show what will happen and ask, for example: "Mark CV revision 4 and letter revision 2 as sent today, and copy both PDFs to `applications/acme/`?"
   - The date is always today. If the user sent it on another day, say that the record will say today.
   - Name only what step 2 found: CV only, or CV and letter.
5. **Mark sent.** Only after the user's yes in chat for these revisions, run:
   - `cv sent <JOB-id> --revision N --application <folder> --confirmed-by-user --json` (N = `draft.revision`)
   - then, if there is a letter: `cv letter sent <JOB-id> --revision M --application <folder> --confirmed-by-user --json` (M = `letter.revision`)
   - Leave out `--application` when the user chose no folder.
   - Never pass `--confirmed-by-user` without that yes. A yes for some revisions never counts for others: if a revision changed since you asked, ask again.
   - It fails with `status: 409`: show `error` ("Export revision N first", "already marked sent", "changed since this page loaded it"); run `draft show` / `letter show` again and go back to step 2. `status: 400` "No folder applications/…": back to step 3.
6. **Say what changed.** In one line each:
   - The DOCX and PDF of each sent revision are kept in `cvs/versions/` and `letters/versions/`, so later exports do not replace them.
   - The PDFs are copied into `applications/<folder>/`. A different file with the same name stays; the new one gets `_rN` in its name. The CV's `accepted` file there names the sent CV.
   - `tracker.md` and `tracker.json` are not changed.
7. **Learn.** Run `cv learn --json`. If `proposals` is not empty, say how many, and ask: "Do you want to look at them now?" Yes: hand over to `cv-learn`. No: stop.

## Rules

- Marking sent is the user's decision. Run `sent` and `letter sent` only after the user's yes in chat, for those revisions.
- Never approve or export here; never write an `approved` or `sent` field by hand.
- Never edit files in `cvs/`, the letters folder, or `applications/<folder>/` by hand, from Edit, Write or Bash. Only the commands write them.
- Never change `applications/tracker.md` or `tracker.json`.
- Never submit an application for the user.
- Do not commit in the data folder unless the user asks.
