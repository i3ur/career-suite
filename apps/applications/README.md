# Applications

Saved jobs, stages, interview prep and the outcome report. The tracker scans the job folders in your data folder, keeps one row per job, and serves a dashboard where you record what happened.

It is Python (standard library only, run with [uv](https://docs.astral.sh/uv/)), moved here from the old Career Tracker. A TypeScript port is planned.

## Run

From the career-suite root:

```bash
npm run applications          # scan applications/, then open the dashboard at http://127.0.0.1:8765/
npm run applications:scan     # refresh applications/tracker.json and tracker.md only
npm run applications:report   # response rate and furthest stage, by positioning and role family
npm run applications:report -- --missing   # sent rows that still have no stage
npm run applications:test     # unit tests (also part of npm run check)
```

The data folder is found like every other app: `CAREER_DATA`, else the `.career-data` file in the career-suite root. Jobs live in `<data>/applications/<company>/job/`, which the CV app's `job-create-jd` skill writes.

## Tracker

Each row records the furthest **stage** reached, with a date per stage: `no_response`, `screen_reject`, `assessment`, `recruiter_call`, `technical_interview`, `final_round`, `offer`. Set it from the dashboard dropdown when something happens. `tracker.json` is the source; `tracker.md` is an export.

A row links its best CV. A CV file is one whose name has `_CV`, as the CV app names exports (`<First>_<Last>_<Company>_<Title>_CV.pdf`). For older files named another way, set `CAREER_CV_PREFIX` (for example your first name) and files that contain it count too.

The report is a hint at this sample size and never changes the bank.

## Interview prep

When a row has an upcoming interview, the dashboard shows **Prepare for the interview**. It creates `applications/<slug>/interview-packs/<role-slug>/v1.md` from the JD and the bank. From the command line: `npm run --silent applications:prep -- init --row-id <id>`. The [`interview-prep`](skills/interview-prep/SKILL.md) skill fills the pack.

## Layout

| Path | What |
| --- | --- |
| `tools/update_applications_tracker.py` | The scan: rows from job folders, CV links, preserved user state |
| `tools/serve_tracker.py`, `tools/tracker_web/` | Dashboard server and page |
| `tools/report.py` | Outcome report |
| `tools/interview_prep_pack.py` | Interview prep packs |
| `tools/bank_store.py`, `tools/validate_bank.py`, `tools/list_positioning.py`, `tools/cvkit/` | A Python reader of Bank v2, used by interview prep. Its JSON Schemas are `packages/core/schemas` |
| `skills/` | `applications-tracker`, `interview-prep` (linked from `packages/core/skills`) |
