# Gap Checker

Checks a job description (JD) against the Evidence Bank. It reads every current fact in the bank with its context, so it knows which work is current. Sources, record IDs and the person's name and contact details stay local: the model gets temporary labels. It gets the JD from text, a URL or a local file, asks the model for a report, and removes citations the model invented.

You can use it in three ways: the CV page (Check fit), the `npm run jobs` CLI, or the HTTP service.

## CLI

```bash
npm run jobs -- save <URL | file | text> [--title T] [--company C] [--url U]
npm run jobs -- check JOB-…            # rate the requirements, write the fit and the gaps
npm run jobs -- list
npm run jobs -- gaps [JOB-…]
npm run jobs -- show JOB-…             # requirement list and latest fit, no model call
npm run jobs -- requirements JOB-… --set list.json   # replace the list: [{id?, requirement, need?}]
npm run jobs -- context JOB-…          # read duties, stacks and interview steps again; requirements and fit stay
npm run jobs -- fmt                    # rewrite older JD files in the two-part layout
```

Every command takes `--json`. The `job-create-jd`, `job-reqs` and `job-fit` skills use it.

## Files it writes

All in the data folder.

- `jobs/JOB-….md`: the JD. It has two parts:
  - `# Original posting`: the employer's text, word for word. The check reads only this.
  - `# Requirements found by the check`, after the first check: `- R1: …` lines under `## Must-have` and `## Nice-to-have`, then, not rated: the duties, the role's stack, the company's stack and the interview process ("Not described in the posting." when there is none). Older files have one `## Stack` section and no interview section; `jobs context` renews them.
- `fits/v3/FIT-<job>.json`: the fit. Every requirement's verdict, the facts behind it and the reasoning. It is stale after a change to the requirements or the bank.
- `gaps/v3/GAP-<job>-R<n>.json`: one file per requirement rated `gap` or `partial`.

Rules:

- The first check saves the requirement list. Later checks rate the same list, so each requirement keeps its R number.
- `requirements --set` keeps the id of each line that has one. A new line gets the next free `R<n>`. A dropped id is never used again, and its open gap is removed at the next check.
- A gap seen before keeps its first-found date. Open gaps the bank now covers are removed. Gaps you closed (`status: closed`) stay.

The fit prompt is in `packages/core/skills/job-fit/rules.md`. The code reads it from there.

## HTTP service

`npm run gap` starts it at http://127.0.0.1:4310. It listens on 127.0.0.1 only.

- `POST /report {posting, model?}`: JD text, URL or file path. Returns the checked report, with the text of each cited fact. 400 for bad input. 422 when the text is not a JD or the URL can't be read.
- `POST /report {job, model?}`: checks a saved JD (`JOB-…`) and writes its gaps and fit. Returns the report plus `job`, `gaps` (`written`, `removed`, `kept`) and `fit`. 404 for an unknown JD.
- `POST /jobs {posting, title?, company?}`: saves a JD. 201 when new; 200 with the saved JD when the same URL or text is already saved.
- `GET /jobs`, `GET /gaps`: saved JDs (without their text) and the gap list.
- `GET /bank`: the evidence labels, and the bank exactly as the model reads it.