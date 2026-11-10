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
npm run bank -- check --bank DIR             # check a Bank v2 folder (exit 1 on errors; --strict: wording warnings are errors)
npm run bank -- fmt --bank DIR               # rewrite Bank v2 files in canonical form
npm run bank -- convert --to DIR [--plan F]  # today's bank -> Bank v2 under DIR, with REPORT.md (dry run; never touches the data folder)
```

There is no CI: run `npm run check` yourself, or let the agent run it when it changes code. `bank:compare` needs `~/work/career-tracker` (or `--career-tracker DIR`) and `python3`; it is not part of `check` because it reads your real data.

## @career/core

`readBank(dir)` reads today's bank format (Career Tracker's `bank/`) into a `Bank`: raw records (`kind`, `id`, `fields`, `body`, `file`, `line`), the confirmed notes, typed views (`claims()`, `roles()`, `stories()`, `guardrails()`, `positionings()`, `backlog()`, `situation()`), `eligibleClaims()` (the one eligibility query every app uses), and links in both directions. It reads exactly what `tools/validate_bank.py` reads. Validation and writing come in roadmap step 0.4.

### Bank v2 (`v2` namespace)

Format `evidence-bank/2` (roadmap step 0.7). One Markdown file per entity, `<folder>/<id>.md`, YAML frontmatter for the fields and a body for free text. The folder is the status: `claims/`, `roles/`, `projects/`, `stories/`, `situation/`, `notes/` and `log/` hold confirmed entities; `review/questions/` holds open questions; `sources/` holds the files entities cite. `bank.md` carries the format version, and readers refuse a version they don't support.

- `v2.readBankV2(dir)`: entities, typed `claims()` and `roles()`, `eligibleClaims()`, one-way links with computed `linksTo()`.
- `v2.serializeEntity` / `v2.writeEntity`: canonical form (fixed field order, block lists, no folding); reading then writing gives the same text. Every YAML scalar is read as text (failsafe schema); Python readers should use `yaml.BaseLoader`.
- `src/bank-v2/schemas.ts`: one Zod schema per kind, plus `bank.md` and CV positioning. It is the source: TypeScript types come from it, and `npm run schemas` writes the JSON Schema files in `packages/core/schemas/` for Python and other readers (a test fails when they are out of date).
- `v2.checkBank(dir)`: the schemas, then filename = id, ids unique, links resolve, cited notes and source files exist, and as warnings: each wording against its statement (no number the statement lacks, no verb stronger than the statement's), printed Claims without a wording, non-canonical files, passed `review_after`, facts not `checked` for 12 months.
- `v2.convertBank(oldBank, outDir, plan)`: today's format to v2. The plan (where open Backlog items go, which Projects to create) is personal, so it lives in the data folder.

`resolveDataRoot()` finds the data folder: `CAREER_DATA`, else the first line of `.career-data` in the repo root.
