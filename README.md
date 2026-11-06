# career-suite

Code for the career products that replace Career Tracker one app at a time (see the "Career products: migration roadmap" doc). Your data lives in a separate private repo, `~/work/career-data`; nothing personal goes in this one.

```
apps/evidence-bank/   Evidence Bank app (empty until phase 3)
packages/core/        shared data format and file access (@career/core)
```

Later steps add `apps/cv-letters`, `apps/applications`, `apps/self-education`, `services/gap-checker`, `tools/cv-render` and `home/`.

## Setup

Node 22.18 or newer.

```bash
npm install
export CAREER_DATA=~/work/career-data   # or: echo ~/work/career-data > .career-data
```

## Commands

```bash
npm run check                 # typecheck + tests; run before every commit
npm run bank -- stats         # record counts of the bank in the data folder
npm run bank -- show CLM-...  # one record or note as JSON
npm run bank:compare          # TypeScript reader vs Career Tracker's Python validator, record by record
```

There is no CI: run `npm run check` yourself, or let the agent run it when it changes code. `bank:compare` needs `~/work/career-tracker` (or `--career-tracker DIR`) and `python3`; it is not part of `check` because it reads your real data.

## @career/core

`readBank(dir)` reads today's bank format (Career Tracker's `bank/`) into a `Bank`: raw records (`kind`, `id`, `fields`, `body`, `file`, `line`), the confirmed notes, typed views (`claims()`, `roles()`, `stories()`, `guardrails()`, `positionings()`, `backlog()`, `situation()`), `eligibleClaims()` (the one eligibility query every app uses), and links in both directions. It reads exactly what `tools/validate_bank.py` reads. Validation and writing come in roadmap step 0.4.

`resolveDataRoot()` finds the data folder: `CAREER_DATA`, else the first line of `.career-data` in the repo root.
