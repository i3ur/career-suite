# career-suite

Code for the career products that replace Career Tracker one app at a time (see the "Career products: migration roadmap" doc). Your data lives in a separate private repo, `~/work/career-data`; nothing personal goes in this one.

```
home/                 home screen: `npm start` opens it, it links every product
apps/cv-letters/      CV and Letters app: job intake, fit view, CV drafts and cover letters at /cv (@career/cv-letters)
apps/evidence-bank/   Evidence Bank app (empty until phase 3)
packages/core/        shared data format and file access (@career/core)
packages/ui/          shared UI kit: layout, buttons, tables, cards, badges (@career/ui)
services/gap-checker/ Gap Checker service: posting in, cited gap report out (@career/gap-checker)
tools/cv-render/      Python CV renderer: a draft to DOCX and PDF, Career Tracker's layout (roadmap 1.6)
```

Later steps add `apps/applications` and `apps/self-education`.

## Setup

Node 22.18 or newer. For CV export: [uv](https://docs.astral.sh/uv/), LibreOffice (`soffice`), poppler (`pdftotext`) and the IBM Plex Serif font, as Career Tracker needs.

```bash
npm install
(cd tools/cv-render && uv sync)         # the renderer's Python and python-docx
export CAREER_DATA=~/work/career-data   # or: echo ~/work/career-data > .career-data
```

## Commands

```bash
npm start                     # home screen at http://127.0.0.1:5170, opens the browser (--port N, --no-open)
npm run status                # what runs: the home screen and each tool, with pid
npm run stop                  # stop the home screen and every tool it started (-- gap-checker: just that tool)
npm run gap                   # Gap Checker service at http://127.0.0.1:4310 (see below)
npm run check                 # typecheck + tests + the renderer's Python tests; run before every commit
npm run bank -- stats         # entity counts of the Bank v2 bank in the data folder, by kind
npm run bank -- show CLM-...  # one Bank v2 entity (Claim, Role, note ...) as JSON
npm run bank -- check --bank DIR             # check a Bank v2 folder (exit 1 on errors; --strict: a missing or unapproved wording is an error)
npm run bank -- approve CLM-... --bank DIR   # stamp a Claim's current wordings as approved (--all: every Claim with wordings)
npm run bank -- fmt --bank DIR               # rewrite Bank v2 files in canonical form
npm run bank -- new claim --from F.json [--dry-run]  # add one Claim and the note it cites (bank-claim skill): code picks the ids, no wording, no approval
npm run bank -- convert --to DIR [--plan F]  # today's bank -> Bank v2 under DIR, with REPORT.md (dry run; never touches the data folder)
npm run bank -- init DIR                     # new data folder: empty Bank v2, the apps' folders, git init (DIR must be empty and outside every git repo)
npm run --silent data-root -- --json         # data folder state: no-folder, folder-missing, no-bank, bad-bank or ok, with the path
npm run cv                                   # the CV app without the page, for agents: every command, below
```

There is no CI: run `npm run check` yourself, or let the agent run it when it changes code.

## Home screen

`npm start` runs one process (`home/src/server/main.ts`): a JSON API under `/api` and Vite for the React page, which reloads when you change its code. It runs under `tsx watch`, so it also restarts by itself when server code changes (`home/src/server`, `packages/core`); tools it started keep running through a restart. The page lists every product (`home/src/products.ts`) and shows the Bank v2 counts from the data folder.

It also runs the tools you use today until their new apps exist: Career Tracker (`make scan serve`, port 8765), Gap Checker (`pnpm dev`, port 3000) with its service (`npm run gap`, port 4310) and Self Education (`npm run learn -- serve`, port 7878). Each has Start, Stop and Log on the page, and a dot that shows whether something listens on its port, with the pid and whether the home screen started it.

- A tool the home screen starts runs in the background in its own process group; its pid file and log are in `career-suite/.run/`.
- Ctrl-C on `npm start` stops the home screen and every tool it started. `npm run stop` does the same from another terminal.
- Stop on the page, or `npm run stop -- <tool>`, also stops a tool you started yourself (found through `lsof` on its port).

API: `GET /api/summary` (`{ bank, tools }`), `POST /api/tools/<id>/start|stop` (only from the page itself: other origins get 403), `GET /api/tools/<id>/log`.

## CV and Letters

`npm start`, then CV and Letters on the home screen (`/cv`). Roadmap 1.3: job intake and the fit view; 1.4: draft and edit a job's CV; 1.5 review; 1.6 export; 1.7 approve, mark sent, versions and generic CVs; 1.8 cover letters and motivations; 1.9 learn from sent CVs; 1.10 on-demand critique.

### How a CV is made

A CV is picked, not written: every line is an approved wording of the Claims it cites, word for word. Code and models check it; only you approve it. A fact that is not in the bank becomes a Claim first, from your own words (`bank-claim`).

```
job posting ─► requirements ─► fit (strong / partial / gap)
                                    │
Evidence Bank ─► approved wordings ─┤
                                    ▼
 1 skeleton ─► 2 pick lines ─► 3 summary writer ─► 4 review (code check + judge)
                                                       │            ▲
                                                       │   5 edit ──┘  (each save = new revision)
                                                       ▼
            6 you approve ─► 7 export PDF + DOCX ─► 8 you send it ─► 9 mark sent ─► later: cv-learn
```

| # | Step | Who | Command (`npm run cv -- …`) | Skill |
| --- | --- | --- | --- | --- |
| 1 | Skeleton: header, education, languages, role headings and dates; `selection: agent` | code | `draft new <JOB> --skeleton [--relocation]` | cv-draft |
| 2 | Pick lines from the whole bank, guided by the fit (`SELECTION.md`, ADR 0001) | agent | `draft save` | cv-draft |
| 3 | Headline, descriptor, Professional Summary | model (one Opus call) | `draft summary` | cv-draft |
| 4 | Review: the code check (any finding blocks) and the judge (flags: fix or accept) | code + model | `review` | cv-draft, cv-edit |
| 5 | Edit, review again until you are happy; a critique only when you ask | agent, on your words | `draft show --edit`, `draft save` | cv-edit, cv-critique |
| 6 | Approve this revision and each judge flag | you | `approve --confirmed-by-user` | cv-export |
| 7 | Export PDF and DOCX, copy to the application folder | code | `export`, `file` | cv-export |
| 8 | Submit on the employer's site | you | — | — |
| 9 | Mark sent; later, your hand edits become proposed first wordings | you | `sent`, `learn accept\|decline` | mark-sent, cv-learn |

`draft show --json` returns `next.step`, from the same records the gates check (`apps/cv-letters/src/next.ts`): `review` (no review, or it is for an older revision) → `fix` (code findings) or `approve` (clean, or only judge flags) → `export` → `sent` → `done`. Any save makes a new revision, and the cycle starts again at `review`. A yes for one revision never counts for another.

The bullets below describe the page, where code places the lines from the fit; agent drafts (step 2) and the page share everything from the review on.

- **Job intake** (`/cv`): paste a posting's text, URL or a file path on this Mac; it is saved into `jobs/` like `npm run jobs -- save`. The same posting again opens the job already saved.
- **Fit view** (`/cv/JOB-…`): Check fit runs Gap Checker on the saved job in the home screen's process (the service on 4310 need not run) and shows every requirement: its verdict, the reasoning, the Claims it cites with their text, and the gap file a gap or partial line wrote. Below it: the Claims a CV for this job may use, every Claim a strong or partial line cites (`fitClaims`).
- Each check writes `fits/FIT-<job>.md` in the data folder (`@career/core`: `readFit`, `writeFit`), next to `gaps/`. `npm run jobs -- check` and `POST /report {job}` write it too.
- **CV draft** (`/cv/JOB-…/draft`, roadmap 1.4): Draft CV builds the CV from the job's fit and saves it as `cvs/CV-<job>.md`. It cites only the fit's Claims (`fitClaims`) plus the parts every CV has: identity, contact, education and language Claims, and each Role's title, dates and location Claims ("Open to relocation" only when you tick it). Claims go where Career Tracker's `create-cv-for-jd` puts them with default placements: Skills, or a bullet under their Role, must-have lines first; each prints its first wording. For a job CV the summary writer (one model call, `CV_SUMMARY_MODEL`, else the review's model) then writes the headline, descriptor and Professional Summary from the posting, the whole fit (gaps too), every approved CV-eligible Claim and the CV's other lines; each Summary sentence cites what it draws on, and may cite any approved CV-eligible Claim, not only the fit's. Rewrite summary (`cv draft summary`) writes them again as a new revision. On the page you edit a line's text, reorder, delete, cite another allowed Claim, or add a line from an unused one; Role headings and dates stay as drafted. Saving refuses a Claim the fit doesn't allow and shows the rest as advice: a line citing nothing, a Claim whose wordings aren't approved (as the commit hook), a line in your own wording. Draft again replaces the draft and your edits.
- **Review** (roadmap 1.5, rules: "CV review rules" doc from 0.9): runs after every save and on the Review button, and saves `cvs/REVIEW-<job>.md` (which revision it checked, every finding). Two parts, and every finding blocks: the **code check** (`@career/core` `codeCheck`) checks only exact facts: every line cites a Claim, ids exist and are Claims, cited Claims may print on a CV (public_cv; identity and contact may be application_only), no Claim outside the fit, role headings and dates match the Role, every number in a line is in a cited Claim ("five" = "5"). The **faithfulness judge** (`apps/cv-letters/src/judge.ts`, one `claude -p` call as Gap Checker (GAP_MODE); Opus unless REVIEW_MODEL says otherwise, since Sonnet missed a dropped hedge on the eval) reads each line in your own words next to its cited Claims and flags one that says more: a new name or tool, a skill or level word, a stronger verb, added scope, a dropped hedge, a tenure figure stretched over another role. Lines that copy a wording or statement aren't sent. Findings show on their lines and in a list; a review of an older revision shows as out of date. Approving comes after it (1.7).
- The format lives in `@career/core` (`cv-draft.ts`): `buildDraft`, `checkDraft`, `readDraft`, `writeDraft`. Each line of the body ends with the ids it cites, `text <!-- CLM-A CLM-B -->`; a role heading lists its Role id first.
- **Export** (roadmap 1.6): pick a template and Export on the draft page. The saved draft goes through `tools/cv-render` (`python -m cvrender render`), Career Tracker's renderer moved here: its layout, its layout QA, and its PDF checks (LibreOffice converts the DOCX; the PDF's words and fonts must match the DOCX). Both files land in `cvs/CV-<job>.docx` and `.pdf` together or not at all, and `cvs/EXPORT-<job>.md` records the revision and template; a job's CV (and letter) is also copied into its application folder, `applications/<folder>/` (the one whose `job/` holds `<Title> at <Company>.md`, else the company's name in lower case with hyphens; never made), as `<Name>_<Company>_<Title>_CV.docx` and `.pdf`. A file of that name already there that the last unsent export didn't write (a sent CV, one you made) stays; the copy gets `_r<n>` instead. The record lists the copies (`application`, `copied`); an export of an older revision shows as out of date. The links download them as `<Name>_<Company>_<Title>_CV.pdf`. The only template is Career Tracker's one-column ATS layout (`cvrender/templates.py`). Export renders only an approved revision (1.7) and refuses a draft its own checks refuse. CV_RENDER_PYTHON overrides the renderer's Python (default `tools/cv-render/.venv`).
- **Approve, mark sent, versions** (roadmap 1.7): Approve needs the review of the revision on screen. A code finding always blocks; a judge flag blocks unless you tick "I disagree" on it. Approving copies the revision to `cvs/versions/CV-<x>-r<n>.md` with the flags you approved over. Mark sent (after exporting the approved revision) copies its DOCX and PDF beside that copy and, if you pick an `applications/<folder>`, the PDF into it with an `accepted` pointer, so Career Tracker's dashboard and interview packs find the CV that went out. The Versions list on the draft page shows every approved revision and downloads the sent ones.
- **Headline and generic CVs** (1.7): a draft's headline and descriptor (front matter; printed under your name) cite no Claim and the review doesn't check them; a job CV's come from the summary writer (the default setup's stay when it gives none it can use). Generic CVs (`/cv/SETUP-…/draft`, listed on `/cv`) are drafted from a setup in `cvs/setups/` (its Claims, in order, and its headline) and go through the same review, approval and export. The three setups started as Career Tracker's generic targets; on the seeding run (2026-11-17) each cited the same entities as `create-generic-cv`. Career Tracker's CV commands retired in 1.7; 1.4's and 1.6's comparisons with it (same entities on both saved jobs; same DOCX and PDF on the Harbor Lane draft, rerun on 1.7's code) are no longer scripts here.
- **Cover letters** (roadmap 1.8, `/cv/JOB-…/letter`, from a job's page): first your **motivation**, why you want this job in your own words, saved with the job as `motivations/MOT-<job>.md` (not in the bank). Past motivations sit beside it to reuse passages from, and all of them are listed at `/cv/motivations`. Then **Draft letter**: an agent (one `claude -p` call; Opus unless LETTER_MODEL says otherwise) writes 3 to 5 paragraphs from the motivation and the Claims the job's fit allows, under the same wording rules as a CV. The app adds your header (name, location, contact; relocation only when ticked), the greeting, "Best regards," and your name, and saves `letters/LETTER-<job>.md`: one paragraph per line, each citing `MOT-<job>` and/or Claims. You edit, reorder, cite or uncite; saving refuses a Claim outside the fit or another job's motivation. **Review** is the CV's: the code check (every paragraph cites a source, except the greeting, sign-off, name and one short polite sentence with no number or name; Claims may print and are in the fit; numbers are in a cited Claim or the motivation) and the judge, which also reads the motivation and flags a reason or fact it doesn't give. Approve, export (`python -m cvrender letter`: name, contact line, paragraphs, in the CV's look; downloads as `<Name>_<Company>_<Title>_Letter.pdf`) and mark sent work as for a CV, under `letters/` (`REVIEW-`, `EXPORT-`, `versions/`). Mark sent can copy the PDF to `applications/<folder>/`; the folder's `accepted` pointer stays the CV's. Replaces Career Tracker's `letter_pipeline.py` and its company-fit Claims.
- **Learn from sent CVs** (roadmap 1.9, `/cv/learn`, linked from `/cv`): when two sent CVs reword the same Claim the same way by hand, it proposes that wording as the Claim's new first wording, so later CVs start from it. Sources: Career Tracker's accepted CVs (the `wording` edits in `applications/<slug>/precedent.toml`, grouped by archetype as Career Tracker grouped them, same `L-…` ids) and CVs marked sent here (a line citing one Claim that isn't its first wording; grouped as `cv-app`). A Claim reworded differently on each CV gives one option per wording. Accept writes the wording first, a note `UCN-<date>-learn-<hex>` in its evidence and `checked`; the approval stamp is renewed only if the Claim's wordings were approved before. Decline appends to `applications/learn-decisions.toml`, Career Tracker's list, which is also read. Career Tracker's other proposals (headline, descriptor, lead, cut, Skills label, Summary sentence) changed Positioning profiles, deleted in 1.7, so they're not made. On the real data (2026-11-18) it made 43 proposals, each matching Career Tracker's learn exactly; Career Tracker's other 5 wording proposals are for Claims 0.10 deleted. A wording with a number of years is proposed only for a `CLM-TENURE-*` Claim (Career Tracker parsed the tenure scope; none of its proposals needed that).
- **Critique on demand** (roadmap 1.10): `npm run cv:critique -- <JOB-id | SETUP-id> [--revision N]` (or `npm run cv -- critique`), or ask Claude in the data folder for a CV critique (the `cv-critique` skill). It scores 22 rules in five parts (R3, measured bullets, is advice only and leaves the score alone) (top, Skills, recent roles, earlier roles, whole CV) 0-2 each, quoting the line behind every score, and names the three fixes that matter most; the rules are in `apps/cv-letters/src/critique.ts` and the "CV critique rules" doc. It writes `cvs/critiques/CRITIQUE-<id>-r<revision>.md` and blocks nothing: faithfulness and numbers stay with the review. Any Markdown CV works too: `npm run cv:critique -- cv.md --posting posting.md`. `npm run cv:critique-eval` runs it on your rated CVs (Career Tracker's `evals/critique.toml`) and compares its scores with your ratings, overall and per part.
- `npm run cv:review-eval -- [--checker code|judge] [--case TEXT] [--model ID]` checks 1.5's done-when against Career Tracker's verdicts eval (`evals/verdicts.toml`): each case's edit goes into Career Tracker's frozen Acme draft, which is turned into this app's draft (each line cites its Evidence Map anchor's Claims), then reviewed. Code cases run no model; judge cases call the judge once each. The two `fit_case = "example-co"` cases are skipped while that fixture's fit matrix names Claims the real bank no longer has (Career Tracker's own eval fails them the same way).

**Command line, for agents** (`npm run cv -- <command>`, `apps/cv-letters/src/cli.ts`): you don't type these; skills run them when you ask in chat. Every route of the API below has a command that calls the same function, so the gates and messages are the page's (a test, `test/cli-parity.test.ts`, fails when a route has no command). `npm run cv` lists them: `jobs`, `job`, `setups`, `draft show|new|save`, `review`, `templates`, `export`, `file`, `approve`, `sent`, `version-file`, `applications`, `motivations`, `motivation save`, `letter show|new|save|review|approve|export|sent|file|version-file`, `learn`, `learn accept|decline`, `critique`. Job intake and the fit check stay `npm run jobs -- save | check`. Every command takes `--json` and prints the JSON the page gets; `draft show` and `letter show` add `next`, the next step by the same gates and why. `draft show --edit` (and `letter show --edit`) prints the body `draft save --file` takes back. Download commands print the file's path. approve, sent and learn accept/decline are your decisions: they refuse without `--confirmed-by-user`, and an agent passes it only after you say so in chat, for that revision.

**Skills, for agents** (`packages/core/skills/<name>/SKILL.md`; `.claude/skills` links there): `apply` walks a job application step by step and names each step's skill. `bank-claim` turns your story behind a gap into a new Claim and note (`bank new claim`), only when the story is real evidence, then hands over to `bank-wording` and a new `job-fit` check. CV steps: `cv-draft` (draft from the fit, review), `cv-edit` (change the draft through `draft show --edit` and `draft save`, review again when you say it is ready, offer a critique), `cv-export` (ask for your approval of that revision, export PDF and DOCX, give the links); `cv-critique` only when you ask. Then `letter` (asks why you want the job and saves it in your words as the motivation, drafts and reviews the letter, asks for your approval, exports), `mark-sent` (after you say you sent it: marks the CV and letter sent on your yes and copies the PDFs to the application folder) and `cv-learn` (wordings sent CVs share, proposed as new first wordings; the bank changes only on your yes). The letter writer's prompt is `packages/core/skills/letter/rules.md` ("## Writer instructions"); `letter.ts` reads it. The review judge's prompt is `packages/core/skills/cv-draft/rules.md` ("## Judge instructions"); `judge.ts` reads it. A Claude Code hook (`.claude/settings.json` → `apps/cv-letters/src/draft-guard.ts`) blocks Edit and Write on files in the data folder's `cvs/`, letters folder and `motivations/`, so every change goes through `draft save`, `letter save` or `motivation save` and the review sees it. It does not catch Bash writes.

API under `/api/cv` (`apps/cv-letters/src/api.ts`): `GET /jobs`, `POST /jobs {posting, title?, company?}`, `GET /jobs/<id>`, `POST /jobs/<id>/check {model?}`, `GET /jobs/<id>/draft`, `POST /jobs/<id>/draft {relocation?, replace?}`, `PUT /jobs/<id>/draft {revision, draft}`, `POST /jobs/<id>/review`, `POST /jobs/<id>/approve {revision, accept?}`, `POST /jobs/<id>/export`, `POST /jobs/<id>/sent {revision, application?}`, `GET /setups`, `GET /applications`; letters: `GET /motivations`, `GET|POST|PUT /jobs/<id>/letter`, `PUT /jobs/<id>/motivation {text}`, `POST /jobs/<id>/letter/review|approve|export|sent`, `GET /jobs/<id>/letter/export/docx|pdf`; learn: `GET /learn`, `POST /learn/<L-id>/accept|decline`; a generic CV's routes are the same under `/setups/<SETUP-id>/`. Writes are accepted only from the page itself.

## Gap Checker service

`services/gap-checker` holds Gap Checker's logic (roadmap 1.1): it reads the bank through `@career/core`'s Bank v2 reader (`eligibleClaims()`: public_cv Claims, each with its Role so the report knows what work is current), fetches a posting from a URL or a local file, asks Claude for the report and removes invented citations. The Gap Checker page (`~/work/gap-checker`) and its eval call it over HTTP; start it with `npm run gap` before them.

- `POST /report` `{ posting, model? }`: posting text, URL or file path; returns the checked report with the text of each cited Claim. 400 for bad input, 422 when the text is not a posting or the URL can't be read.
- `GET /bank`: the eligible Claims and Roles, and the bank exactly as the model reads it (the eval's judge uses it).
- `POST /report` `{ job, model? }`: checks a saved job (`JOB-…`) from its saved text and writes what it found into the data folder's `gaps/`; returns the report plus `job` and `gaps` (`written`, `removed`, `kept`). 404 for an unknown job.
- `POST /jobs` `{ posting, title?, company? }`: saves a posting (text, URL or file) into `jobs/`; 201 when new, 200 with the job already saved for the same URL or text.
- `GET /jobs`, `GET /gaps`: saved jobs (without their text) and the gap list.
- `POST /report {job}` also answers `fit`, the check's whole fit matrix, which it writes to `fits/`.
- `GET /health`.

Saved jobs and the gap list (roadmap 1.2) also work without the service:

```
npm run jobs -- save <URL | file | text> [--title T] [--company C] [--url U]
npm run jobs -- check JOB-…            # writes gaps/GAP-…-R<n>.md
npm run jobs -- list
npm run jobs -- gaps [JOB-…]
npm run jobs -- show JOB-…             # requirement list and latest fit, no model call
npm run jobs -- requirements JOB-… --set list.json   # replace the list: [{id?, requirement, need?}]
npm run jobs -- fmt                   # rewrite older job files in the two-part layout
```

Every `jobs` command takes `--json` (for the `job-create-jd`, `job-reqs` and `job-fit` skills). `requirements --set` keeps the id of each line that has one, gives a new line the next free `R<n>` (a dropped id is never reused), and the next check rates the new list; its open gap for a dropped line is removed then. The gap/fit prompt is in `packages/core/skills/job-fit/rules.md`; the code reads it from there.

Each check also writes the job's fit matrix, `fits/FIT-<job>.md`: every requirement's verdict, the Claims behind it and the reasoning, strong lines included. A job file has two parts under headings: `# Original posting` (the employer's text, word for word; the check reads only this) and, after the first check, `# Requirements found by the check` (`- R1: …` lines under `## Must-have` and `## Nice-to-have`, then the duties and stack, not rated). Older job files keep the list in the frontmatter and are still read. A job's first check saves its requirement list; later checks rate that same list instead of reading the posting again, so a requirement keeps its R number. A check writes one gap file per requirement rated `gap` or `partial`, named `GAP-<job>-R<n>`; a gap seen before keeps its first-found date, open gaps the bank now covers are removed, and gaps you closed (`status: closed`) are left alone. The format lives in `@career/core` (`jobs.ts`): `saveJob`, `readJobs`, `readGaps`, `writeJobGaps`.

It listens on 127.0.0.1 only. Settings: `GAP_MODE` (`local`, the default: `claude -p` on your Claude login; `remote`: Anthropic API, needs `ANTHROPIC_API_KEY`), `GAP_MODEL` (default model: `claude-opus-5-5`), `MODEL_LOG` (`1` saves every model call, fit check, CV judge, letter and critique, with its full request and response as one JSON file in `logs/model-calls/` of the data folder, or in `MODEL_LOG_DIR`; off by default), `GAP_SERVICE_PORT` (4310), `BANK_PATH` (else `bank/` in the data folder).

## @career/ui

React components every app shares, styled by `@career/ui/styles.css` (import it once per app). Colours are CSS variables on `:root` that follow the system light or dark mode; every class starts with `ck-`.

- Layout: `AppShell` (top bar with the suite name and app links, then the page), `Page` (title, description, actions), `Section`, `Grid`.
- `Button`: `primary`, `secondary` or `ghost`, `sm` or `md`; with `href` it renders a link.
- `Card` (title, badge on the right, footer), `Stat` and `Stats` for counts.
- `Badge` (`neutral`, `good`, `warn`, `bad`, `info`) and `StatusDot`.
- `Table`: typed columns (`cell` renders a cell, `numeric` right-aligns), rows, and a message when empty.
- `EmptyState` and `Message` (info, warning, error).

Add a component when a second app needs it; app-only styles stay in the app.

## @career/core

`readBank(dir)` reads today's bank format (Career Tracker's `bank/`) into a `Bank`: raw records (`kind`, `id`, `fields`, `body`, `file`, `line`), the confirmed notes, typed views (`claims()`, `roles()`, `stories()`, `guardrails()`, `positionings()`, `backlog()`, `situation()`), `eligibleClaims()` (the one eligibility query every app uses), and links in both directions. It reads exactly what `tools/validate_bank.py` reads. Validation and writing come in roadmap step 0.4.

### Bank v2 (`v2` namespace)

Format `evidence-bank/2` (roadmap step 0.7). One Markdown file per entity, `<folder>/<id>.md`, YAML frontmatter for the fields and a body for free text. The folder is the status: `claims/`, `roles/`, `projects/`, `stories/`, `situation/`, `notes/` and `log/` hold confirmed entities; `review/questions/` holds open questions; `sources/` holds the files entities cite. `bank.md` carries the format version, and readers refuse a version they don't support.

- `v2.readBankV2(dir)`: entities, typed `claims()` and `roles()`, `eligibleClaims()`, one-way links with computed `linksTo()`.
- `v2.serializeEntity` / `v2.writeEntity`: canonical form (fixed field order, block lists, no folding); reading then writing gives the same text. Every YAML scalar is read as text (failsafe schema); Python readers should use `yaml.BaseLoader`.
- `src/bank-v2/schemas.ts`: one Zod schema per kind, plus `bank.md` and CV positioning. It is the source: TypeScript types come from it, and `npm run schemas` writes the JSON Schema files in `packages/core/schemas/` for Python and other readers (a test fails when they are out of date).
- `v2.checkBank(dir)`: the schemas, then filename = id, ids unique, links resolve, cited notes and source files exist, and as warnings: each wording against its statement (no number the statement lacks, no verb stronger than the statement's), printed Claims without a wording, non-canonical files, passed `review_after`, facts not `checked` for 12 months.
- `v2.convertBank(oldBank, outDir, plan)`: today's format to v2. The plan (where open Backlog items go, which Projects to create) is personal, so it lives in the data folder.

`resolveDataRoot()` finds the data folder: `CAREER_DATA`, else the first line of `.career-data` in the repo root. `dataStatus()` reports its state without throwing; `initDataFolder(dir)` makes a new one.
