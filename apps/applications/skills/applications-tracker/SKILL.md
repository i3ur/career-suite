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

Scripts (same as the Makefile):

```bash
npm run applications:scan
cd apps/applications && uv run --quiet python tools/serve_tracker.py --port 8765
```

On open, upcoming interviews render as a sticky on-site reminder with **Prepare for the interview**. That button runs `npm run --silent applications:prep -- init --row-id <id>`, writes `applications/<slug>/interview-prep-request.md`, and copies the prompt. The pack is `applications/<slug>/interview-packs/<role-slug>/vN.md` (`latest` points at the current file). The click opens that pack. It does not pass `--new-version`.

Optional fixed date for backfill (tests or replays):

```bash
npm run applications:scan -- --date 2026-09-01
```

Report the tracker path and a short summary: companies added/removed, Applied dates backfilled, status changes.

### Where to run it, and what the output means

Run the scan where `.career-data` (or `CAREER_DATA`) points at the real data folder. A worktree without it scans nothing.

The scan never drops a row on its own. It prints `Rows: N before, M after (K scanned)`. If a row's job file is missing, the row is kept untouched with `missing_source: true`, and the scan prints `WARNING: kept row <id> (no job file under applications/<slug>/job; …)`. Read those lines every time.

- Running in a worktree: the folder is simply absent. Do nothing, and do not commit that `tracker.json`; re-run in the main checkout.
- Folder really gone or renamed: tell the user. Dropping is only for `--prune` (rows with no state of the user's). Rows holding state (applied, applied date, status past draft, stage, `cv_file`, comments, next event) need `--prune --prune-with-state` as well. Never pass these flags without the user's yes.

## What the script does

1. **Re-scan** every `applications/<company-slug>/job/` folder for `.md`, `.docx`, or `.pdf` job files — **one tracker row per job file**.
2. **Derive row fields**
   - **Company** — from job filename (`<Role> at <Company>`) or slug (`black-forest-labs` → Black Forest Labs).
   - **Role** — first line of the `.md` job file when present, else filename stem before ` at `.
   - **Link** — first job-posting URL in the job file; if none, keep the existing tracker link for that company+role row.
   - **CV date** — earliest CV mtime (a file whose name has `_CV`, or starts with `CAREER_CV_PREFIX`) among the CVs considered for that row (excluding `job/`). A later mtime does not replace a date already stored, so a checkout that restamps every file leaves prep dates in place.
   - **File** — best CV artifact (`accepted` pointer, else `accepted/` > `latest/` > highest `_vN` > `_ATS` > same-stem `.pdf` over its `.docx` > newest); if no CV, link the job file as `[job](...)`.
3. **Preserve user state** from the existing tracker row (JSON first, else markdown; match by company + role):
   - **cv_file** (optional, in `tracker.json`) — CV path under `applications/`, set by hand; wins over matching and the `accepted` pointer
   - **Applied**, **Applied date**, **Status** (`rejected` / `interview` / `withdrawn` / `expired` are sticky)
   - **salary_range**, **comments**, **location**, **cancel_reason**, **compensation_notes**, **next_event**
4. **Apply tracker rules on each run**
   - **Status:** `submitted` when **Applied** is `[X]`; `draft` when `[ ]`; keep sticky statuses.
   - **Applied date:** when **Applied** is `[X]` and **Applied date** is empty, set it to **today**.
   - First migrate from markdown comments: `Interview on DD.MM.YYYY` → `interview` + `next_event`; `Cancel…` → `withdrawn` + `cancel_reason`.

## Ask which CV goes on a row

The scan guesses a CV by filename words. With several roles in one company folder, it attaches a CV only to the role it matches best. So a role can end up with `[job]` although the folder holds a CV.

After `npm run applications:scan`, find rows where that happened (File is `[job]` but the company folder has a CV, or one CV matches several roles). **Ask the user which CV belongs to each such row**, naming the row and the CV files in the folder. Do not guess. Also ask when a new CV is added to a multi-role company. On the answer:

1. Set `cv_file` on that row in `applications/tracker.json` (path relative to `applications/`, e.g. `acme/Ada_Example_Acme_Senior_Engineer_CV.pdf`). The same CV may go on several rows.
2. Re-run `npm run applications:scan`; the row now links that CV and keeps it on later scans.

The `accepted` pointer names only one CV per company, so a multi-role company needs `cv_file` per row.

## Manual edits (user)

Prefer the dashboard (the user opens it with `npm run applications`). JSON is canonical; do not treat `tracker.md` as the editor.

| Field | User action |
|--------|-------------|
| Applied | Checkbox in the dashboard |
| Applied date | Auto-filled; override in JSON/dashboard |
| Status | Select; set `rejected` / `interview` / `withdrawn` / `expired` (position closed before applying) |
| next_event | Date control; drives the on-site reminder |
| Link | Filled from job file when possible |

Re-run the script after adding a company folder, saving a JD (`job-create-jd`), or generating a CV.

## Workflow

```
- [ ] 1. Ensure applications/<company>/job/ has a job description file
- [ ] 2. Set Applied / Status in tracker if needed (optional before run)
- [ ] 3. `npm run applications:scan`
- [ ] 4. Confirm new rows, links, CV dates, Applied date backfill, status
```

## Quality checks

- [ ] Every job file under `applications/*/job/` has a tracker row
- [ ] Any `WARNING: kept row` lines were read and put to the user; the row count before/after matches what you expect
- [ ] Checked **Applied** rows have **Applied date** after the run (unless user intentionally cleared it)
- [ ] Checked **Applied** rows show `submitted` unless status is `rejected`
- [ ] Rows with `[job]` in a folder that has a CV were put to the user (see "Ask which CV goes on a row")
- [ ] **File** points at the accepted CV when `accepted` or `accepted/` is present; otherwise the latest CV artifact, with a same-stem `.pdf` ahead of its `.docx`

## Related skills

- **job-create-jd** — save a posting under `applications/<company>/job/`; run this skill afterward.
- **CV app** (career-suite, `/cv`) — Mark sent with an application folder copies the PDF here and writes the `accepted` pointer; run this skill afterward so **File** follows that pointer.
- **interview-prep** — Prepare for the interview button / interview prep pack.
