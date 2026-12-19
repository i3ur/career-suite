# @career/core

The data format and file access that every app uses. It also holds the agent skills, in `skills/<name>/` (`.claude/skills` in the repo root links there).

## Data folder

- `resolveDataRoot()` finds the data folder: `CAREER_DATA`, else the first line of `.career-data` in the repo root.
- `dataStatus()` reports its state without throwing: `no-folder`, `folder-missing`, `no-bank`, `bad-bank` or `ok`. `npm run --silent data-root -- --json` prints it.
- `initDataFolder(dir)` makes a new data folder with an empty v2 bank by default. With `--format v3` first intake creates the bank. Both create the application folders and initialise Git. `npm run bank -- init DIR` calls it. The folder must be empty and outside every git repo.

## Bank format (`v2` namespace)

Format `evidence-bank/2`. One Markdown file per entity, `<folder>/<id>.md`: YAML front matter for the fields, and a body for free text.

- The folder is the status. `claims/`, `roles/`, `projects/`, `stories/`, `situation/`, `notes/` and `log/` hold confirmed entities. `review/questions/` holds open questions. `sources/` holds the files that entities cite.
- `bank.md` carries the format version. Readers refuse a version they don't support.

Functions:

- `v2.readBankV2(dir)`: entities, typed `claims()` and `roles()`, `eligibleClaims()`, and one-way links with computed `linksTo()`.
- `v2.serializeEntity` and `v2.writeEntity`: the canonical form (fixed field order, block lists, no folding). Reading and then writing gives the same text. Every YAML scalar is read as text (failsafe schema), so Python readers should use `yaml.BaseLoader`.
- `src/bank-v2/schemas.ts`: one Zod schema per kind, plus `bank.md` and CV positioning. TypeScript types come from it. `npm run schemas` writes JSON Schema files to `schemas/` for Python and other readers. A test fails when they are out of date.
- `v2.checkBank(dir)` checks:
  - the schemas, filename = id, unique ids, links that resolve, and cited notes and source files that exist;
  - as warnings: each Wording against its Statement (no number the Statement lacks, no verb stronger than the Statement's), printed Claims without a Wording, files not in canonical form, a passed `review_after`, and facts not `checked` for 12 months.
- `v2.convertBank(oldBank, outDir, plan)`: converts the older bank format to v2. The plan is personal, so it lives in the data folder.

The legacy converter uses `readBank(dir)` and refuses banks with a version manifest.

## Bank v3

Use `readVersionedBank(dir)` for checked reads and `v3.previewProposal(dir, input)` for private previews. The [v3 workflow](../../docs/bank-v3/bank-v3.md#confirm-and-maintain-records) covers first intake, corrections, deletions and recovery. Setup and applications remain on v2.

## Bank CLI

Stats, show, check and fmt select the version from `bank.md`. The Wording rules and new, approve and init commands below apply to v2.

```bash
npm run bank -- stats                        # entity counts, by kind
npm run bank -- show CLM-...                 # one entity as JSON
npm run bank -- check --bank DIR             # exit 1 on errors; --strict: a missing or unapproved Wording is an error
npm run bank -- approve CLM-... --bank DIR --confirmed-by-user   # approve a Claim's Wordings (--all: every Claim)
npm run bank -- fmt --bank DIR               # rewrite files in canonical form
npm run bank -- new claim --from F.json [--dry-run]   # add one Claim and the Note it cites; code picks the ids
npm run bank -- convert --to DIR [--plan F]  # older format -> v2 under DIR, with REPORT.md
npm run bank -- init DIR                     # a new data folder
```

Approving is the user's decision. An agent passes `--confirmed-by-user` only after the user says yes in chat.

## Other formats

JDs and gaps (`jobs.ts`), CV drafts, reviews, exports, setups and versions (`cv-*.ts`) and learn proposals (`learn.ts`). See [apps/cv/README.md](../../apps/cv/README.md) for how they are used.
