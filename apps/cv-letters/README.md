# CV and Letters

Makes a CV and a cover letter for a job description (JD) from the Evidence Bank. Every line cites the Claims it comes from. Open it with `npm start`, then CV and Letters on the home page (`/cv`). Agents use the same functions through `npm run cv`.

The steps, from JD to sent CV, are in the [root README](../../README.md#how-a-cv-is-made). Words in bold are in [GLOSSARY.md](../../GLOSSARY.md).

## Two ways to pick lines

- **On the page**, code places the lines. A draft cites only the fit's Claims (`fitClaims`) plus the parts every CV has: identity, contact, education, languages, and each Role's title, dates and location. "Open to relocation" prints only when you tick it.
- **By the agent** (the `cv-draft` skill), code writes only a skeleton (`draft new --skeleton`, `selection: agent`). The agent picks lines from the whole bank, guided by the fit. It may cite any CV-eligible Claim. Rules: `packages/core/skills/cv-draft/SELECTION.md`. Why: [ADR 0001](../../docs/adr/0001-agent-picks-job-cv-lines.md).

From the review on, both kinds of draft work the same way.

## The steps

### JD and fit

- **Save a JD** (`/cv`): paste its text, a URL or a file path. It is saved in `jobs/`, like `npm run jobs -- save`. The same JD again opens the one already saved.
- **Check fit** (`/cv/JOB-…`): runs [Gap Checker](../../services/gap-checker/README.md) in the home page's process. It shows every requirement: its verdict, the reasoning, the Claims it cites, and the gap file of a gap or partial line. Each check writes `fits/FIT-<job>.md`.

### Draft

- **Draft CV** (`/cv/JOB-…/draft`) saves `cvs/CV-<job>.md`. Claims go into Skills or under their Role, must-have lines first. Each prints its first Wording.
- **Summary**: one model call (`CV_SUMMARY_MODEL`, else the review's model) writes the headline, descriptor and Professional Summary. It reads the JD, the whole fit, every approved CV-eligible Claim and the CV's other lines. Each Summary sentence cites what it uses. `cv draft summary` writes them again as a new revision.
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
- **Judge** (`src/judge.ts`, one `claude -p` call; Opus unless `REVIEW_MODEL` says otherwise): reads each line next to its cited Claims and flags one that says more. For example: a new name or tool, a skill or level word, a stronger verb, added scope, a dropped hedge, or a tenure figure moved to another role. Lines that copy a Wording or Statement are not sent. Its prompt is `packages/core/skills/cv-draft/rules.md` ("## Judge instructions").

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

### Cover letters

From a JD's page (`/cv/JOB-…/letter`):

1. **Motivation**: why you want this job, in your own words. Saved as `motivations/MOT-<job>.md` (not in the bank). Past motivations are listed at `/cv/motivations`, to reuse.
2. **Draft letter**: one model call (Opus unless `LETTER_MODEL` says otherwise) writes 3 to 5 paragraphs from the motivation and the Claims the fit allows, under the CV's wording rules. The app adds your header, the greeting, "Best regards," and your name. Saved as `letters/LETTER-<job>.md`: one paragraph per line, each citing `MOT-<job>` and/or Claims. Prompt: `packages/core/skills/letter/rules.md` ("## Writer instructions").
3. **Review**: the CV's code check and judge. Every paragraph cites a source, except the greeting, sign-off, name and one short polite sentence with no number or name. The judge also reads the motivation and flags a reason or fact it doesn't give.
4. **Approve, export, mark sent** work as for a CV, under `letters/`. The PDF downloads as `<Name>_<Company>_<Title>_Letter.pdf`.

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
- Commands: `jobs`, `job`, `setups`, `draft show|new|save|summary`, `review`, `templates`, `export`, `file`, `approve`, `sent`, `version-file`, `applications`, `motivations`, `motivation save`, `letter show|new|save|review|approve|export|sent|file|version-file`, `learn`, `learn accept|decline`, `critique`.
- Every command takes `--json` and prints what the page gets.
- `draft show` and `letter show` add `next`: the next step (`review` → `fix` or `approve` → `export` → `sent` → `done`) and why. Any save makes a new revision and starts again at `review`.
- `draft show --edit` prints the body that `draft save --file` takes back.
- `approve`, `sent` and `learn accept|decline` are your decisions. They refuse without `--confirmed-by-user`. An agent passes it only after you say yes in chat, for that revision.

A Claude Code hook (`src/draft-guard.ts`) blocks Edit and Write on the data folder's `cvs/`, `letters/` and `motivations/`, so every change goes through `draft save`, `letter save` or `motivation save` and the review sees it. It does not catch writes from the shell.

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
| `letter` | Asks for your motivation, then drafts, reviews and exports the letter. |
| `mark-sent` | Marks the CV and letter sent after you sent them. |
| `cv-learn` | Shows proposed Wordings from sent CVs. The bank changes only on your yes. |

## API

Under `/api/cv` (`src/api.ts`). Writes are accepted only from the page itself.

- JDs: `GET /jobs`, `POST /jobs {posting, title?, company?}`, `GET /jobs/<id>`, `POST /jobs/<id>/check {model?}`.
- CV: `GET|POST|PUT /jobs/<id>/draft`, `POST /jobs/<id>/review|approve|export|sent`.
- Letters: `GET /motivations`, `PUT /jobs/<id>/motivation {text}`, `GET|POST|PUT /jobs/<id>/letter`, `POST /jobs/<id>/letter/review|approve|export|sent`, `GET /jobs/<id>/letter/export/docx|pdf`.
- Learn: `GET /learn`, `POST /learn/<L-id>/accept|decline`.
- Other: `GET /setups`, `GET /applications`.
- A generic CV's routes are the same under `/setups/<SETUP-id>/`.

## Evals

- `npm run cv:review-eval -- [--checker code|judge] [--case TEXT] [--model ID]` checks the review against rated cases. Run it after changing the judge or the code check.
- `npm run cv:critique-eval` compares the critique's scores with your own ratings.

Both read their cases from a private folder (`--career-tracker DIR`), so they don't run without it yet.
