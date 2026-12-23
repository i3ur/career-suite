---
name: applications-tracker
description: >-
  Re-scan applications/*/job folders and refresh applications/tracker.json plus the
  tracker.md export. Use when the user asks to update, refresh, or sync the applications
  tracker, after saving a new JD, or after generating a CV for a company folder.
disable-model-invocation: true
---

# Applications tracker

Refresh `applications/tracker.json` (canonical) and regenerate `applications/tracker.md` (export) from the filesystem.

## Run

From repo root, the agent command is:

```bash
npm run applications:scan
```

`npm run applications` scans, then serves the dashboard in the foreground and never returns; it is for the user. Dashboard: `http://127.0.0.1:8765/`.

To serve the dashboard without opening a browser: `npm run applications:serve`.

Board opens by default. **Prepare for the interview** there, or **Prepare** on Today, opens the interview preparation page and writes nothing. **Generate pack** on that page does what `npm run --silent applications:prep -- init --row-id <id>` does, writes `applications/<slug>/interview-prep-request.md`, and shows the prompt. The pack is `applications/<slug>/interview-packs/<role-slug>/vN.md` (`latest` points at the current file). It does not pass `--new-version`.

Optional fixed tracker generation date (tests or replays):

```bash
npm run applications:scan -- --date 2026-09-01
```

Report the tracker path and a short summary: new rows, missing files and records that need review.

### Where to run it, and what the output means

Run the scan where `.career-data` (or `CAREER_DATA`) points at the real data folder. A worktree without it scans nothing.

The scan never drops a row on its own. It prints `Rows: N before, M after (K scanned)`. If a row's job file is missing, the row is kept untouched with `missing_source: true`, and the scan prints `WARNING: kept row <id> (no job file under applications/<slug>/job; …)`. Read those lines every time.

- Running in a worktree: the folder is simply absent. Do nothing, and do not commit that `tracker.json`; re-run in the main checkout.
- Folder really gone or renamed: tell the user. Dropping is only for `--prune` (rows with no state of the user's). Rows holding state (applied, applied date, status past draft, stage, `cv_file`, comments, next event) need `--prune --prune-with-state` as well. Never pass these flags without the user's yes.

## What the scan does

1. **Re-scan** every `applications/<company-slug>/job/` folder for `.md`, `.docx`, or `.pdf` job files — **one tracker row per job file**.
2. **Derive row fields**
   - **Company** — from job filename (`<Role> at <Company>`) or slug (`globex-labs` → Globex Labs).
   - **Role** — first line of the `.md` job file when present, else filename stem before ` at `.
   - **Link** — first job-posting URL in the job file; if none, keep the existing tracker link for that company+role row.
   - **File** — the row's `cv_file`, the CV the user said was sent. The scan never guesses a CV from file names. No `cv_file`: link the job file as `[job](...)`. A `cv_file` that no longer exists prints `WARNING: row <id>: cv_file … is missing`.
   - **CV date** — that CV's mtime. A later mtime does not replace a date already stored, so a checkout that restamps every file leaves dates in place.
3. **Preserve user state** from the existing `tracker.json` row (match by company + role):
   - **cv_file** (in `tracker.json`) — CV path under `applications/`, set with `npm run applications:cv -- set`, the dashboard, or `mark-sent`
   - **Applied**, **Applied date**, **Status**, **stage** and **stage_dates**
   - **salary_range**, **comments**, **location**, **cancel_reason**, **compensation_notes**, **next_event**
4. Preserve conflicting records for review. A missing Applied date stays blank. Never infer an outcome from elapsed time.

## Follow-ups

Use **Today** or the application details to **Set date**, **Snooze** or **Dismiss** a follow-up. A follow-up becomes due on day 15 by default. Dismiss hides it for the current stage. Only use **No response** when the user explicitly records that outcome before any reply.

Keep follow-ups separate from `next_event`, which schedules interviews. The dashboard owns `applications/reminders.json`. Rescans preserve reminders for retained rows. Never use a reminder to infer a reply, send a message or change a calendar.

## Every application that went out has its CV

A row past draft (or marked applied) must have `cv_file`. The scan prints `NO CV: N applied row(s) have no CV assigned` with their ids, and the dashboard marks them "No CV assigned". For each such row, **ask the user which CV they sent**. Do not guess.

```bash
npm run --silent applications:cv -- list <row-id>        # the row's CV and the files in its company folder, numbered, newest first
npm run --silent applications:cv -- set <row-id> <N|path> [--applied] [--date YYYY-MM-DD]
npm run --silent applications:cv -- missing              # applied rows without a CV
npm run --silent applications:cv -- clear <row-id>
```

Show the user the numbered list and set the one they pick. The same CV may go on several rows. A file not in the folder: ask the user to put it into `applications/<company>/` first. `set` rescans, so `tracker.md` follows. Add `--json` for machine output.

## Manual edits (user)

Prefer the dashboard (the user opens it with `npm run applications`). JSON is canonical; do not treat `tracker.md` as the editor.

| Field | User action |
|--------|-------------|
| Applied | Checkbox in the dashboard |
| Applied date | Set when marking applied. Correct missing dates in the dashboard. |
| Status | Select; set `rejected` / `interview` / `withdrawn` / `expired` (position closed before applying) |
| next_event | Date control; drives the on-site reminder |
| Link | Filled from job file when possible |
| CV | Pick from the CV list in the row's detail panel |

Re-run the script after adding a company folder, saving a JD (`job-create-jd`), or generating a CV.

## Workflow

```
- [ ] 1. Ensure applications/<company>/job/ has a job description file
- [ ] 2. Set Applied / Status in tracker if needed (optional before run)
- [ ] 3. `npm run applications:scan`
- [ ] 4. Confirm new rows, links, CV dates, preserved Applied dates, status
- [ ] 5. Ask about each `NO CV` row and set its CV
```

## Quality checks

- [ ] Every job file under `applications/*/job/` has a tracker row
- [ ] Any `WARNING: kept row` lines were read and put to the user; the row count before/after matches what you expect
- [ ] Flag missing application dates for review
- [ ] Confirm the scan preserved recorded statuses and stages
- [ ] No `NO CV` rows left, or each was put to the user

## Related skills

- **job-create-jd** — save a posting under `applications/<company>/job/`; run this skill afterward.
- **mark-sent** — marks the CV sent, copies the PDF into the company folder and sets it as the row's `cv_file`, applied.
- **interview-prep** — Prepare for the interview button / interview prep pack.
