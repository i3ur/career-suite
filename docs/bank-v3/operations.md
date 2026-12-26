# Operating the Evidence Bank

Run the commands from the career-suite root. Pass `--bank DIR` to choose a bank; without it, they use the data folder's bank.

## Start a new bank

1. `npm run bank -- init ~/career-data` makes the data folder, and `echo ~/career-data > .career-data` points career-suite at it.
2. `npm run --silent data-root -- --json` says `no-bank` until the first facts are saved.
3. First intake saves the person and the first Source together, through [preview and apply](bank-v3.md#confirm-and-maintain-records). The `bank-intake` skill does this with you.

## Keep it healthy

- `npm run bank -- check --strict` reads every record and verifies its confirmation stamp. It changes nothing.
- Never edit a record by hand: its stamp stops matching and the bank no longer opens. Undo the edit with the data folder's Git history, then make the change through preview and apply.
- `.retired.json` lists removed IDs, so that they are never used again. Keep it with the bank.
- Commit the data folder after a session of changes. The bank and `cvs/v3/` belong together: approved Wordings and CV history cite the bank.

## Try something on a copy

```sh
sandbox=$(mktemp -d)
cp -R packages/core/test/fixtures/sample-bank "$sandbox/bank"
CAREER_DATA="$sandbox" npm run bank -- check --strict
```

`CAREER_DATA` applies to that command only and leaves `.career-data` alone. Restart a running service after changing it. The Gap Checker page checks that its service uses the same bank.

## Recover

- **A write was interrupted.** Run `npm run --silent bank -- recover --bank DIR` before any other write. [What it does](bank-v3.md#publication-and-recovery)
- **A record or file is wrong.** Restore it from the data folder's Git history, then run `check --strict`.
- **The whole folder is lost or damaged.** Restore your own backup into a new folder, run `check --strict` there, and only then point `.career-data` at it. Keep the damaged folder until you have compared the two.

## Open an old CV

- An approved revision keeps the draft, evidence and Wordings it used, so it opens whatever the bank says now: `npm run cv -- versions <id>`, `version show <id> <N>`, `version-file <id> <N> pdf`.
- A CV sent before the current format is in `cvs/versions/`. `versions` marks it `legacy`; add `--legacy` to `version-file`. Its citations point to records of the earlier format. They are history, not links into today's bank.
- Files in `cvs/versions/` and `revisions/` are never rewritten.
