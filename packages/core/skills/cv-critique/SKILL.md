---
name: cv-critique
description: Critique a CV the way a recruiter and hiring manager would read it, rule by rule, and talk through what to fix. Use only when the user asks for a CV critique, a recruiter's opinion, a second opinion or "how good is this CV". Not part of drafting, review or approval.
---

# CV critique

An on-demand opinion on how a CV reads for one job (roadmap 1.10). It scores 22 rules in five parts (top, Skills, recent roles, earlier roles, whole CV) from the "CV critique rules" doc, quotes the line behind each score, and names the three fixes that matter most. It never blocks anything: the review on the draft page still owns faithfulness and numbers, and approval stays the user's.

The user is not a native English speaker. Explain in plain, short sentences.

Run the commands from career-suite. They find the data folder (career-data) themselves. To get its path, run `npm run --silent data-root`. Paths like `cvs/…` are inside the data folder.

```
npm run --silent cv:critique -- <JOB-… | SETUP-…> [--revision N]
npm run --silent cv:critique -- <file.md> --posting <posting.md> --out <report.md>
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes.

## Steps

1. **Pick the CV.** A job CV by its job id (`JOB-…`), a generic CV by its setup id (`SETUP-…`), an approved or sent version with `--revision N` (see `cvs/versions/`), or any Markdown CV file with its posting. Ask only if the user's words fit more than one.
2. **Run the critique.** It takes a minute or two (one Opus call). It writes `cvs/critiques/CRITIQUE-<id>-r<revision>.md` for a data-folder CV and prints the score, the five parts and the fixes.
3. **Report.** Give the score, the three fixes, and the parts that scored lowest, each with its quoted line. Keep it short; offer the full report path.
4. **Talk it through.** When the user disagrees with a score, say which rule it came from and what the rule asks. Note their view: if it is about the rule itself, suggest changing the rule in `apps/cv-letters/src/critique.ts` and the "CV critique rules" doc, and adding their part ratings to Career Tracker's `evals/critique.toml`.
5. **Fixing.** Edits happen on the draft page in the CV app (/cv/<id>/draft), where the review checks them. Changing a wording means the bank-wording skill. Do not edit the draft file or the bank from this skill unless the user asks; then save through the app so the review runs.

## Rules in short

Top: headline fits the job and never claims a level above the job title (code sets T1 to 0); Summary leads in 2–4 sentences, not a list of titles; contact without unneeded relocation lines.
Skills: no self-rating; about 7 focused lines; every item the job needs is shown in a role.
Recent roles: open with scope or the most relevant work; achievements, not duties; about half measured; active verbs and the user's own part; why it mattered; 3–8 lines of 1–2 printed lines; senior scope for senior jobs; no vague scale words.
Earlier roles: condensed; the kept lines serve the job.
Whole CV: must-haves shown in roles; the employer's domain; each fact in its place and once; 1–2 pages; consistent dates and headings; no spelling or grammar errors (an error caps the score at 6).
