# CV

Makes a CV for a job description (JD) from the Evidence Bank. Every line cites the Claims it comes from. Open it with `npm start`, then CV on the home page (`/cv`). Agents use the same functions through `npm run cv`.

Words in bold are in [GLOSSARY.md](../../GLOSSARY.md).

## How a CV is made

A CV is picked, not written. Every line is an approved Wording of the Claims it cites, word for word. Code and a model check it. Only you approve it. If a fact is missing from the bank, it becomes a new Claim first, from your own words.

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
| 4 | **Review**: a code check of exact facts, and a **Judge** that flags lines that say more than their Claims | code + model |
| 5 | Edit and review again, until you are happy | agent, on your words |
| 6 | Approve this **Revision** | you |
| 7 | Export PDF and DOCX | code |
| 8 | Send it on the employer's site | you |
| 9 | Mark it sent. Later, your hand edits can become new first Wordings | you |

## Two ways to pick lines

- **On the page**, code places the lines. A draft cites only the fit's Claims (`fitClaims`) plus the parts every CV has: identity, contact, education, languages, and each Role's title, dates and location. "Open to relocation" prints only when you tick it.
- **By the agent** (the `cv-draft` skill), code writes only a skeleton (`draft new --skeleton`, `selection: agent`). The agent picks lines from the whole bank, guided by the fit. It may cite any CV-eligible Claim. Rules: `packages/core/skills/cv-draft/SELECTION.md`. Why: [ADR 0001](../../docs/adr/0001-agent-picks-job-cv-lines.md).

From the review on, both kinds of draft work the same way.

## The steps

### JD and fit

- **Save a JD** (`/cv`): paste its text, a URL or a file path. It is saved in `jobs/`, like `npm run jobs -- save`. The same JD again opens the one already saved.
- **Check fit** (`/cv/JOB-…`): runs [Gap Checker](../../services/gap-checker/README.md) in the home page's process. It shows every requirement: its verdict, the reasoning, the Claims it cites, and the gap file of a gap or partial line. Each check writes `fits/FIT-<job>.md`. When the requirement list changed after the check, the page says "Check again" (`jobFit` in `@career/core`, the same table `npm run jobs -- show` prints).

### Draft

- **Draft CV** (`/cv/JOB-…/draft`) saves `cvs/CV-<job>.md`. Claims go into Skills or under their Role, must-have lines first. Each prints its first Wording.
- **Summary**: the writer and editor each use their own model settings. The writer creates the headline, descriptor and Professional Summary from the JD, the whole fit, every approved CV-eligible Claim and the CV's other lines. The editor revises the Summary using the cited Claims and additional evidence selected by the writer. Each Summary sentence cites what it uses. `cv draft summary` runs both passes and saves a new revision. [Model settings](#choose-models-and-reasoning-effort)
- **Edit**: change a line's text, reorder, delete, cite another allowed Claim, or add a line from an unused one. Role headings and dates stay as drafted.
- **Save** refuses a Claim the draft may not cite. It shows the rest as advice: a line citing nothing, a Claim whose Wordings aren't approved, a line in your own words.
- Each body line ends with the ids it cites: `text <!-- CLM-A CLM-B -->`. A role heading lists its Role id first. Format: `@career/core` `cv-draft.ts`.

### Review

Runs after every save and on the Review button. It saves `cvs/REVIEW-<job>.md`: which revision it checked, and every finding.

- **Code check** (`@career/core` `codeCheck`), exact facts only:
  - every line cites a Claim, and the ids exist and are Claims;
  - cited Claims may print on a CV (identity and contact may be `application_only`);
  - no Claim the draft may not cite;
  - role headings and dates match the Role;
  - every number in a line is in a cited Claim ("five" = "5").
- **Judge** (`src/judge.ts`, one model call, Opus by default): reads each line next to its cited Claims and flags one that says more. For example: a new name or tool, a skill or level word, a stronger verb, added scope, a dropped hedge, or a tenure figure moved to another role. Lines that copy a Wording or Statement are not sent. Its prompt is `packages/core/skills/cv-draft/rules.md` ("## Judge instructions").

A code finding always blocks approval. A judge flag blocks unless you tick "I disagree" on it.

### Approve, export, mark sent

- **Approve** needs a review of the revision on screen. It copies the revision to `cvs/versions/CV-<x>-r<n>.md`, with the flags you approved over.
- **Export** renders only an approved revision, through [tools/cv-render](../../tools/cv-render/README.md) (`python -m cvrender render`). LibreOffice converts the DOCX to PDF, and the PDF's words and fonts must match the DOCX.
  - Both files land in `cvs/CV-<job>.docx` and `.pdf`, together or not at all. `cvs/EXPORT-<job>.md` records the revision and template.
  - They are also copied to the JD's application folder, `applications/<folder>/`, as `<Name>_<Company>_<Title>_CV.docx` and `.pdf`. A file of that name that the last unsent export didn't write stays; the copy gets `_r<n>`.
  - `CV_RENDER_PYTHON` overrides the renderer's Python (default `tools/cv-render/.venv`).
- **Mark sent** (after exporting the approved revision) copies its DOCX and PDF next to the version, and the PDF to the application folder you pick, with an `accepted` pointer.
- **Versions** on the draft page lists every approved revision and downloads the sent ones.

### Generic CVs

A generic CV (`/cv/SETUP-…/draft`) is drafted from a **Setup** in `cvs/setups/`: its Claims, in order, and its headline. It goes through the same review, approval and export.

### Learn from sent CVs

`/cv/learn`: when two sent CVs reword the same Claim the same way by hand, it proposes that wording as the Claim's new first Wording.

- If a Claim was reworded differently on each CV, each wording is one option.
- **Accept** puts the wording first, adds a note `UCN-<date>-learn-<hex>` to its evidence, and sets `checked`. The approval is renewed only if the Claim's Wordings were approved before.
- **Decline** is saved in `applications/learn-decisions.toml`.
- A wording with a number of years is proposed only for a `CLM-TENURE-*` Claim.

### Critique on demand

Only when you ask. It blocks nothing.

```bash
npm run cv:critique -- <JOB-id | SETUP-id> [--revision N]
npm run cv:critique -- cv.md --posting posting.md
```

It scores 22 rules in five parts (top, Skills, recent roles, earlier roles, whole CV), 0–2 each, quotes the line behind every score, and names the three fixes that matter most. It writes `cvs/critiques/CRITIQUE-<id>-r<revision>.md`. Rules: `src/critique.ts`.

## Command line, for agents

`npm run cv -- <command>` (`src/cli.ts`). You don't type these: skills run them when you ask in chat.

- Every API route has a command that calls the same function, so the gates and messages are the page's. `test/cli-parity.test.ts` fails when a route has no command.
- Commands: `jobs`, `job`, `setups`, `draft show|new|save|summary`, `review`, `templates`, `export`, `file`, `approve`, `sent`, `version-file`, `applications`, `learn`, `learn accept|decline`, `critique`.
- Every command takes `--json` and prints what the page gets.
- `draft show` adds `next`: the next step (`review` → `fix` or `approve` → `export` → `sent` → `done`) and why. Any save makes a new revision and starts again at `review`.
- `draft show --edit` prints the body that `draft save --file` takes back.
- `approve`, `sent` and `learn accept|decline` are your decisions. They refuse without `--confirmed-by-user`. An agent passes it only after you say yes in chat, for that revision.

A Claude Code hook (`src/draft-guard.ts`) blocks Edit and Write on the data folder's `cvs/`, so every change goes through `draft save` and the review sees it. It does not catch writes from the shell.

## Skills

In `packages/core/skills/<name>/SKILL.md`:

| Skill | What it does |
| --- | --- |
| `apply` | Walks a job application step by step and names each step's skill. |
| `job-create-jd`, `job-reqs`, `job-fit` | Save a JD, fix its requirement list, check the fit. |
| `bank-claim` | Turns your story behind a gap into a new Claim and Note, only when the story is real evidence. |
| `bank-wording` | Writes Wordings and asks you to approve them. |
| `cv-draft`, `cv-edit`, `cv-export` | Draft and review; change the draft; approve and export. |
| `cv-critique` | A critique, only when you ask. |
| `mark-sent` | Marks the CV sent after you sent it. |
| `cv-learn` | Shows proposed Wordings from sent CVs. The bank changes only on your yes. |

## API

Under `/api/cv` (`src/api.ts`). Writes are accepted only from the page itself.

- JDs: `GET /jobs`, `POST /jobs {posting, title?, company?}`, `GET /jobs/<id>`, `POST /jobs/<id>/check {model?}`.
- CV: `GET|POST|PUT /jobs/<id>/draft`, `POST /jobs/<id>/review|approve|export|sent`.
- Learn: `GET /learn`, `POST /learn/<L-id>/accept|decline`.
- Other: `GET /setups`, `GET /applications`.
- A generic CV's routes are the same under `/setups/<SETUP-id>/`.

## Evals

- `npm run cv:review-eval -- [--checker code|judge] [--case TEXT] [--model ID]` checks the review against rated cases. Run it after changing the judge or the code check.
- `npm run cv:critique-eval` compares the critique's scores with your own ratings.

Both read their cases from a private folder (`--career-tracker DIR`), so they don't run without it yet.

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

Include only the tasks and settings you want to configure. Omitted values use the usual settings. Effort can be `low`, `medium`, or `high`. The built-in CV model is Opus. The writer and critique use high effort by default, and the editor, review, and evaluator use medium. The evaluator needs a model when you request it. Critique accepts Claude models.

`--model` and `--effort` override the file for one command. On `draft new` and `draft summary`, they apply to both the writer and editor. `CV_SUMMARY_MODEL` still takes precedence over the file for those two calls. `REVIEW_MODEL` still takes precedence for factual review and accepts Claude model IDs. The writer, editor, and critique use `REVIEW_MODEL` as a fallback when those tasks have no other model choice. For example, `npm run cv -- review JOB-… --effort high` uses the resolved review model with high effort.

GPT uses signed-in Codex CLI sessions. Claude uses the local or remote connection selected by `GAP_MODE`. Keep credentials with your provider. The job fit check uses Gap Checker's existing `GAP_MODEL` setting.

## Compare Professional Summaries

Run `node --import tsx apps/cv/scripts/compare-summary.ts JOB-… JOB-…` from the repo root. Each job needs a saved draft and fit. This calls the writer and editor once each per job and prints private JSON lines without saving revisions. Keep the output outside the public repo. For a prompt comparison, run the same jobs before and after the edit with the same model. Saved drafts may include user edits.

Compare `beforeEditing` with `summary` alongside the job posting. Which opening addresses the main need? Which contribution is specific and shows impact? What detail makes the candidate memorable? Which version is easier to read in one pass? Record ties and regressions too. Word counts help check length. `citationIssues` lists sentence numbers with missing or ineligible citations. The output's `settings` shows the resolved model and effort of each requested call.

Add `--judge` to check the edited summary against its cited Claims. With a `models.toml` file, it uses the factual review settings. Without a file, it uses the writer's model at medium effort as before.

### Try GPT and an independent reader

Add `--evaluate` to use the evaluator model from the file or `--evaluator MODEL` to choose a model for this run. Pass `--model` or `--effort` to override both summary passes. GPT calls send input to OpenAI through fresh Codex CLI sessions.

```sh
node --import tsx apps/cv/scripts/compare-summary.ts --model gpt-6.3-astra --evaluator gpt-6.2-sol --judge JOB-…
```

The optional evaluator makes two separate calls. Each receives only the posting and one plain-text summary. Compare `evaluation.before` and `evaluation.after` for the main takeaway, strongest evidence, distinctive details, distractions and whether the reader would continue. This feedback stays in the preview and has no effect on approval. The factual judge checks citations separately.
