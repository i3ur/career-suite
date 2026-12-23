# CV

Makes a CV for a job description (JD) from the Evidence Bank. Every line cites the facts it comes from. Open it with `npm start`, then CV on the home page (`/cv`). Agents use the same functions through `npm run cv`.

Words in bold are in [GLOSSARY.md](../../GLOSSARY.md).

## How a CV is made

A CV is picked, not written. Every line is an approved Wording, or your own edit of one, and cites the facts behind it. Code and a model check it. Only you approve it. If a fact is missing, it goes into the bank first, from your own words.

```
job description ─► requirements ─► fit (strong / partial / gap)
                                         │
Evidence Bank ─► approved wordings ──────┤
                                         ▼
 1 skeleton ─► 2 pick lines ─► 3 summary ─► 4 review (code check + judge)
                                                │            ▲
                                                │   5 edit ──┘  (each save = new revision)
                                                ▼
        6 you approve ─► 7 export PDF + DOCX ─► 8 you send it ─► 9 mark sent ─► later: learn
```

| # | Step | Who |
| --- | --- | --- |
| 1 | Skeleton: header, education, languages, role headings and dates | code |
| 2 | Pick lines from the bank, guided by the fit | agent |
| 3 | Write the headline and the Professional Summary | model |
| 4 | **Review**: a code check of exact facts, and a **Judge** that flags lines that say more than the facts they cite | code + model |
| 5 | Edit and review again, until you are happy | agent, on your words |
| 6 | Approve this **Revision** | you |
| 7 | Export PDF and DOCX | code |
| 8 | Send it on the employer's site | you |
| 9 | Mark it sent. Later, your hand edits can become new Wordings | you |

## Two ways to pick lines

- **On the page**, code places the lines. A draft cites only the fit's evidence, what you add to it, and the parts every CV has: identity, contact, education, languages, and each Role's title and dates. The fit must be current. "Open to relocation" prints only when you tick it.
- **By the agent** (the `cv-draft` skill), code writes only a skeleton (`draft new --skeleton`, `selection: agent`). The agent picks lines from the whole bank, guided by the fit. It may cite every fact, but a new experience or project line must be an approved Wording. Rules: `packages/core/skills/cv-draft/SELECTION.md`. Why: [ADR 0001](../../docs/adr/0001-agent-picks-job-cv-lines.md).

From the review on, both kinds of draft work the same way.

## The steps

### JD and fit

- **Save a JD** (`/cv`): paste its text, a URL or a file path. It is saved in `jobs/`, like `npm run jobs -- save`. The same JD again opens the one already saved.
- **Check fit** (`/cv/JOB-…`): runs [Gap Checker](../../services/gap-checker/README.md) in the home page's process. It shows every requirement: its verdict, the reasoning, the facts it cites, and the gap file of a gap or partial line. Each check writes `fits/v3/FIT-<job>.json`. When the requirements or the bank changed after the check, the page says "Check again" (`jobFit` in `@career/core`, the same table `npm run jobs -- show` prints).

### Wordings

Open **Manage CV Wordings and Setups** from CV, or use `cv wording preview --file FILE` and `cv wording approve --file FILE --token TOKEN --confirmed-by-user`. The JSON has a `wordings` array with `id`, `text`, `section` and `citations`. Add `roleTags`, `role`, `project` or `use` when useful. A citation is `{"id":"CONTRIBUTION-RETRY-REVIEW"}` or `{"id":"ROLE-ACME-2024","path":"title"}`. Check the text and its facts together: a changed fact needs a new approval. The approval does not replace the Judge, which also reads approved Wordings.

### What suits a CV

The bank stores facts. The CV app decides what suits a CV ([ADR 0002](../../docs/adr/0002-bank-stores-facts-not-use.md)). It asks for no permissions.

- **A Wording is the text that may print.** Automatic selection and new lines in an agent Draft use approved Wordings only. A fact without a Wording never becomes an experience line by itself.
- **Each Wording fits** any CV, job CVs only, or none. Set `use` to `any`, `job` or `none` in a Wording proposal, or run `cv wording use <WORDING-id> none --confirmed-by-user`. This is separate from approval of the text.
- **The Summary** may use facts behind a fitting Wording, Role and Person fields, and Skill fields. It may name a Project or Product only when another line of the same CV comes from it.
- **Contact details** print on every CV. Delete the line from a Draft when you do not want it.
- **Models never get** Sources, or the person's name, contact details and profile links. `src/v3/evidence.ts` enforces this.

### Experience in a Summary

For a dated experience total, add `"experience":{"method":"calendar","asOf":"2025-12"}` to a Summary Wording. Cite each selected Role’s `when.from`, `when.to` and title or a Contribution for that Role. Use year-month dates. The preview counts distinct months through the cutoff, including both endpoints. It checks a leading lower bound such as “3+ years” or “Over 3 years”. Check that the selected work supports the subject of the line.

For approximate time on a specific activity, use `"method":"estimates"`. Cite the dates and one Contribution with an explicit “about N years” estimate per completed, non-overlapping Role. Give the total first and the parts in chronological order. The preview shows the calculation. Changed support invalidates approval. Review still checks the rest of the line and sends the calculation to the Judge.

### Draft

- **Draft CV** (`/cv/JOB-…/draft`) places the approved Wordings behind the fit's evidence under their Role, or in Skills, must-have lines first.
- **Summary**: the writer and editor each use their own model settings. The writer creates the headline, descriptor and Professional Summary from the JD, the whole fit, the bank's facts and the CV's other lines. The editor revises the Summary using the cited facts and additional evidence selected by the writer. Each Summary sentence cites what it uses. `cv draft summary` runs both passes and saves a new revision. [Model settings](#choose-models-and-reasoning-effort)
- **Edit**: change a line's text, reorder, delete, cite other allowed evidence, or add a line from an unused Wording. Role headings and dates stay as drafted.
- **Replace**: a new draft over an old one needs `--replace --revision N` with the current Revision.

### Review

Runs after every save and on the Review button. It records which revision it checked and every finding.

- **Code check** (`src/v3/draft.ts`), exact facts only:
  - every line cites evidence that exists in the bank and that this draft may cite;
  - work and project lines sit under the Role or Project their facts belong to;
  - role headings and dates match the Role;
  - every number in a line is in a cited fact ("five" = "5").
- **Judge** (`src/v3/models.ts`, one model call): reads each line next to its cited facts and flags one that says more. For example: a new name or tool, a skill or level word, a stronger verb, added scope, a dropped hedge, or a tenure figure moved to another role. Its prompt is `packages/core/skills/cv-draft/rules.md` ("## Judge instructions").

A code finding always blocks approval. A judge flag blocks unless you tick "I disagree" on it. A change to the cited facts makes the Review stale; an unrelated new fact makes only the fit stale.

### Approve, export, mark sent

- **Approve** needs a review of the revision on screen and fixes its template. It keeps the draft, the review, the flags you approved over, and a private copy of the evidence and Wordings used. That record stays readable when the bank changes.
- **Export** renders only an approved revision, through [tools/cv-render](../../tools/cv-render/README.md) (`python -m cvrender render`). LibreOffice converts the DOCX to PDF, and the PDF's words and fonts must match the DOCX.
  - The first export checks that the facts still say the same, then keeps both files and their checksums with the revision. Exporting again returns the same files.
  - They are also copied to the JD's application folder, `applications/<folder>/`, as `<Name>_<Company>_<Title>_CV.docx` and `.pdf`. A different file of that name stays; the copy gets `_r<n>`.
  - `CV_RENDER_PYTHON` overrides the renderer's Python (default `tools/cv-render/.venv`).
- **Mark sent** checks the exported files and records the date. It copies the PDF to the application folder you pick, with an `accepted` pointer.
- **Versions** on the draft page lists every approved revision and downloads its files. `cv version show <target> <N>` prints the saved evidence record.

### Generic CVs

A generic CV (`/cv/SETUP-…/draft`) is drafted from a **Setup**: approved Wordings in order, with its own headline and descriptor and what they cite. Preview and save one on the Wordings and Setups page, or with `cv setup preview` and `cv setup apply`. It goes through the same review, approval and export.

### Files

All in `cvs/` of the data folder. Keep them in its private history.

| Path | What |
| --- | --- |
| `v3/wordings.json`, `v3/setups/SETUP-….json` | Approved Wordings and Setups |
| `v3/<JOB or SETUP id>/draft.json`, `review.json` | The working draft and its latest review |
| `v3/<id>/revisions/<n>/approved.json` | An approved revision: draft, review, evidence, digest |
| `v3/<id>/revisions/<n>/export/`, `sent.json` | Its PDF, DOCX and checksums, and when it was sent |
| `v3/critiques/`, `v3/learn-declined.json` | Critiques, and declined proposals |
| `versions/` | CVs sent before the current bank format: read-only, listed under Versions, opened with `cv version-file --legacy` |

### Learn from sent CVs

`/cv/learn`: when two sent CVs reword the same facts the same way by hand, it proposes that text as an approved Wording.

- **Accept** approves the exact text and its citations for later CVs. The bank does not change.
- **Decline** is kept, and the proposal does not come back.
- A proposal goes away when a cited fact changed after those CVs were sent.

### Critique on demand

Only when you ask. It blocks nothing.

```bash
npm run cv:critique -- <JOB-id | SETUP-id> [--revision N]
npm run cv:critique -- cv.md --posting posting.md
```

It scores 22 rules in five parts (top, Skills, recent roles, earlier roles, whole CV), 0–2 each, quotes the line behind every score, and names the three fixes that matter most. It writes `cvs/v3/critiques/CRITIQUE-<id>-r<revision>.md`. Rules: `src/critique.ts`.

The headline check groups R&D Manager, Engineering Manager, Technical Manager and Software Development Manager with Lead and Staff. A Director headline still exceeds that level. For titles without a recognised level, the check allows up to Senior.

## Command line, for agents

`npm run cv -- <command>` (`src/cli.ts`). You don't type these: skills run them when you ask in chat.

- Every API route has a command that calls the same function, so the gates and messages are the page's. `test/cli-parity.test.ts` fails when a route has no command.
- `npm run cv` with no command lists them all.
- Every command takes `--json` and prints what the page gets.
- `draft show` adds `next`: the next step (`review` → `fix` or `approve` → `export` → `sent` → `done`) and why. Any save makes a new revision and starts again at `review`.
- `draft show --edit` prints the edit file that `draft save --file` takes back.
- `approve`, `sent`, `claim add`, `wording approve|use`, `setup apply` and `learn accept|decline` are your decisions. They refuse without `--confirmed-by-user`. An agent passes it only after you say yes in chat to that exact thing.

A Claude Code hook (`src/draft-guard.ts`) blocks Edit and Write on the data folder's `cvs/`, so every change goes through `draft save` and the review sees it. It does not catch writes from the shell.

## Skills

In `packages/core/skills/<name>/SKILL.md`:

| Skill | What it does |
| --- | --- |
| `apply` | Walks a job application step by step and names each step's skill. |
| `job-create-jd`, `job-reqs`, `job-fit` | Save a JD, fix its requirement list, check the fit. |
| `bank-claim` | Turns your story behind a gap into confirmed facts, only when the story is real evidence. |
| `bank-wording` | Writes Wordings and asks you to approve them. |
| `cv-draft`, `cv-edit`, `cv-export` | Draft and review; change the draft; approve and export. |
| `cv-critique` | A critique, only when you ask. |
| `mark-sent` | Marks the CV sent after you sent it. |
| `cv-learn` | Shows proposed Wordings from sent CVs. You accept or decline each. |

## API

Under `/api/cv` (`src/api.ts`). Writes are accepted only from the page itself.

- JDs: `GET /jobs`, `POST /jobs {posting, title?, company?}`, `GET /jobs/<id>`, `POST /jobs/<id>/check {model?}`.
- CV: `GET|POST|PUT /jobs/<id>/draft`, `POST /jobs/<id>/draft/summary`, `POST /jobs/<id>/review|approve|sent`, `POST /jobs/<id>/export`, `POST|DELETE /jobs/<id>/claims/<citation>`.
- History: `GET /jobs/<id>/versions`, and each version's record and files.
- Wordings and Setups: `GET|POST /wordings`, `GET|POST /setups`.
- Learn: `GET /learn`, `POST /learn/<L-id>/accept|decline`.
- Other: `GET /applications`, `GET /templates`.
- A generic CV's routes are the same under `/setups/<SETUP-id>/`.

## Evals

- `npm run cv:review-eval -- [--checker code|judge] [--case TEXT] [--model ID]` checks the review against cases with a known verdict, on a synthetic CV. Run it after changing the judge or the code check.
- `npm run cv:critique-eval` compares the critique's scores with your own ratings, from a private folder (`--career-tracker DIR`). `--synthetic` runs one critique on made-up data instead.

## Choose models and reasoning effort

Put an optional `models.toml` in your private data folder. Run `npm run --silent data-root` to find the folder, or install a first configuration with `npm run cv -- models init --file FILE`. Set model and effort directly under each task. The CV app reads the file each time you start a model-backed action, so edits apply to the next action.

```toml
[cv.summary.writer]
model = "gpt-6.3-astra"
effort = "medium"

[cv.summary.editor]
model = "gpt-6.2-sol"
effort = "medium"

[cv.summary.evaluator]
model = "gpt-6.2-sol"
effort = "medium"

[cv.review]
model = "gpt-6.3-astra"
effort = "medium"

[cv.critique]
model = "claude-opus-5-5"
effort = "high"
```

Include only the tasks and settings you want to configure. Omitted values use the usual settings. Effort can be `low`, `medium`, or `high`. The built-in CV model is Opus. The writer and critique use high effort by default, and the editor, review, and evaluator use medium. The evaluator needs a model when you request it. Every task accepts Claude and GPT models.

`--model` and `--effort` override the file for one command. On `draft new` and `draft summary`, they apply to both the writer and editor. `CV_SUMMARY_MODEL` still takes precedence over the file for those two calls. `REVIEW_MODEL` still takes precedence for factual review and accepts Claude model IDs. The writer, editor, and critique use `REVIEW_MODEL` as a fallback when those tasks have no other model choice. For example, `npm run cv -- review JOB-… --effort high` uses the resolved review model with high effort.

GPT uses signed-in Codex CLI sessions. Claude uses the local or remote connection selected by `GAP_MODE`. Keep credentials with your provider. The job fit check uses Gap Checker's existing `GAP_MODEL` setting.

## Compare Professional Summaries

Run `node --import tsx apps/cv/scripts/compare-summary.ts JOB-… JOB-…` from the repo root. Each job needs a saved draft and fit; `--synthetic` uses made-up data instead. This calls the writer and editor once each per job and prints private JSON lines without saving revisions. Keep the output outside the public repo. For a prompt comparison, run the same jobs before and after the edit with the same model. Saved drafts may include user edits.

Compare `beforeEditing` with `summary` alongside the job posting. Which opening addresses the main need? Which contribution is specific and shows impact? What detail makes the candidate memorable? Which version is easier to read in one pass? Record ties and regressions too. Word counts help check length. `citationIssues` lists sentence numbers with missing or unusable citations. The output's `settings` shows the resolved model and effort of each requested call.

Add `--judge` to check the edited summary against its cited facts. With a `models.toml` file, it uses the factual review settings. Without a file, it uses the writer's model at medium effort as before.

### Try GPT and an independent reader

Add `--evaluate` to use the evaluator model from the file or `--evaluator MODEL` to choose a model for this run. Pass `--model` or `--effort` to override both summary passes. GPT calls send input to OpenAI through fresh Codex CLI sessions.

```sh
node --import tsx apps/cv/scripts/compare-summary.ts --model gpt-6.3-astra --evaluator gpt-6.2-sol --judge JOB-…
```

The optional evaluator makes two separate calls. Each receives only the posting and one plain-text summary. Compare `evaluation.before` and `evaluation.after` for the main takeaway, strongest evidence, distinctive details, distractions and whether the reader would continue. This feedback stays in the preview and has no effect on approval. The factual judge checks citations separately.
