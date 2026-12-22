# Bank v3 application rehearsal

I5 supports synthetic checks. Live migration and activation require I7 and a separate decision. Applications never read the [I4 rehearsal manifest](bank-v3-migration.md).

## Select a disposable root

Use a fresh shell from the suite root. These commands create two independent copies and leave the repository pointer alone.

```sh
sandbox=$(mktemp -d)
mkdir "$sandbox/v2" "$sandbox/v3"
cp -R packages/core/test/fixtures/sample-bank-v2 "$sandbox/v2/bank"
cp -R packages/core/test/fixtures/sample-bank-v3 "$sandbox/v3/bank"
export CAREER_DATA="$sandbox/v3"
npm run --silent data-root -- --json
npm run bank -- check --strict
```

Switch `CAREER_DATA` to `"$sandbox/v2"` for comparison. Restart processes after changing their environment. The Gap page checks that its service has the same root and bank contents. Conflicting `BANK_PATH` and Applications `--bank` overrides fail. Standalone bank commands accept `--bank DIR`. Reading, checking or starting an application never converts data.

For a new workspace use `npm run data -- init "$sandbox/new" --format v3`. First intake must confirm a Person and Source together through [preview and apply](bank-v3.md#confirm-and-maintain-records). Omitting the format creates v2.

The guard blocks commits for a missing, invalid or unreadable configured bank. With no configured root, generic checks still run. Identity, contact, profile, issuer, employer, product organisation and customer terms supplement `public-guard.txt`. Before a live switch I7 must compare protected terms across generations and resolve every loss explicitly.

## Browse and correct records

The Evidence Bank groups records under Context, Claims and Sources. Follow links in either direction and inspect provenance, disclosure and ambiguous Roles. Edit a single record or preview deletion. Review changes, affected records, context and Sources before confirming. A changed bank requires a new preview. Use the CLI for creation, linked changes and interrupted write recovery.

## Check a job

The Gap page and saved job view offer individual restricted fields for one evaluation. For a terminal review run `npm run jobs -- check JOB-EXAMPLE --review`. Without selection the model receives public evidence only. Local matching suggests choices. Private fields, Source text, record IDs and permission instructions stay local. A review expires after ten minutes or on use. A change to the posting, model, bank or requirements requires another review.

The provider receives temporary labels. The application stores citations such as `{"id":"ROLE-ACME-2024","path":"title"}` and `{"id":"CONTRIBUTION-RETRY-REVIEW"}`. Each saved job has one disposable result in `fits/v3/` and Gaps in `gaps/v3/`. Checks replace JSON there. V2 Markdown files remain separate. Changed requirements reset their Gap status. The Fit becomes stale on changes to requirements, supplied evidence or relevant disclosure. Opening it does not call a model.

For restricted checks, reusable requirements come from the public pass or the saved list. The service suppresses full model logs and replaces saved reasoning and summaries with a local review notice. The private UI resolves current citations locally. A Gap means insufficient evidence available for this check.

## Prepare an interview

Run `npm run applications:prep -- init --row-id ROW --new-version` for a fresh pack. Existing packs remain intact. Private preparation keeps evidence references and warnings. Answers use public statements with recorded attribution. Run `npm run applications:prep -- answers --row-id ROW` in an interactive terminal for a one-time answer. Select each required field, including restricted actor and involvement fields. The command prints the answer without saving it. Check combinations of details before speaking. Exact name filtering cannot detect every paraphrase.

Self Education has no direct bank reader. Historical CV and application files stay in place. In a synthetic v3 root, the CV app supports agent and Fit selection, generic Setups, Summary, Review, approval, export and learning. The evidence record belongs to the approved Revision. See the [CV rehearsal commands](../../apps/cv/README.md#isolated-migration-and-verification).

## Verification

Run `npm run schemas` and `npm run check` with a disposable root. The [integration tests](../../services/gap-checker/test/v3.test.tsx) exercise both formats. For synthetic model evaluations set `GAP_EVAL_DIR` to a temporary directory with synthetic `config.json` and `labels/`. Point `GAP_SERVICE_URL` at an isolated service using that same root.
