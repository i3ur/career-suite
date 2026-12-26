# @career/core

The data format and file access that every app uses. It also holds the agent skills, in `skills/<name>/` (`.claude/skills` in the repo root links there).

## Data folder

- `resolveDataRoot()` finds the data folder: `CAREER_DATA`, else the first line of `.career-data` in the repo root.
- `dataStatus()` reports its state without throwing: `no-folder`, `folder-missing`, `no-bank`, `bad-bank` or `ok`. `npm run --silent data-root -- --json` prints it.
- `initDataFolder(dir)` makes a new data folder: the folders the apps write into, and Git. The bank itself starts with first intake. `npm run bank -- init DIR` calls it. The folder must be empty and outside every git repo.

## Bank (`v3` namespace)

Format `evidence-bank/3`. One Markdown file per record, `<folder>/<id>.md`: YAML front matter for the fields, and a body for free text. `bank.md` carries the format; readers refuse any other. [Schemas and examples](../../docs/bank-v3/bank-v3-schemas.md)

- `v3.readBankV3(dir)` checks the whole bank, including each record's confirmation stamp, and returns an immutable snapshot with queries (`get`, `cite`, `context`, `linksTo`, …). [Bank API](../../docs/bank-v3/bank-v3.md#bank-api)
- `v3.previewProposal(dir, input)` makes a private preview of a change. Only `bank apply` writes it. [Intake, corrections, deletions and recovery](../../docs/bank-v3/bank-v3.md#confirm-and-maintain-records)
- `src/bank-v3/schemas.ts`: one Zod schema per kind. TypeScript types come from it. `npm run schemas` writes JSON Schema files to `schemas/` for Python and other readers. A test fails when they are out of date. Every YAML scalar is read as text (failsafe schema), so Python readers should use `yaml.BaseLoader`.

## Bank CLI

```bash
npm run bank -- init DIR                     # a new data folder, ready for first intake
npm run bank -- stats                        # record counts, by kind
npm run bank -- show CONTRIBUTION-...        # one record as JSON
npm run bank -- check [--strict]             # exit 1 on errors
npm run bank -- fmt                          # rewrite files in canonical form; stamps stay
npm run bank -- preview --bank DIR --from F.json
npm run bank -- apply --bank DIR --from F.json --preview TOKEN --confirmed-by-user
npm run bank -- recover --bank DIR           # after an interrupted write
```

Confirming is the user's decision. An agent passes `--confirmed-by-user` only after the user says yes in chat to that exact preview.

## Other formats

JDs and gaps (`jobs.ts`), CV drafts, reviews, exports and versions (`cv-*.ts`) and learn proposals (`learn.ts`). See [apps/cv/README.md](../../apps/cv/README.md) for how they are used.
