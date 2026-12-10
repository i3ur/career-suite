---
name: cv-critique
description: Critique a CV the way a recruiter and hiring manager would read it, rule by rule, then check it against reasons real employers gave for rejecting the user, and talk through what to fix. Use only when the user asks for a CV critique, a recruiter's opinion, a second opinion or "how good is this CV", or when the user shares rejection feedback with reasons to keep for later CVs. Not part of drafting, review or approval.
---

# CV critique

An on-demand opinion on how a CV reads for one job (roadmap 1.10). It scores 22 rules in five parts (top, Skills, recent roles, earlier roles, whole CV) from the "CV critique rules" doc, quotes the line behind each score, and names the three fixes that matter most. Then a second pass checks the CV against the employer feedback in `cv-letters/cv-feedback.md` (reasons real employers gave for rejecting the user): each item that applies to the job gets ok, weak or missing, with the quoted line and a fix. That pass has no score. It never blocks anything: the review on the draft page still owns faithfulness and numbers, and approval stays the user's.

Run the commands from career-suite. They find the data folder (career-data) themselves. To get its path, run `npm run --silent data-root`. Paths like `cvs/…` are inside the data folder.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

```
npm run --silent cv:critique -- <JOB-… | SETUP-…> [--revision N]
npm run --silent cv:critique -- <file.md> --posting <posting.md> --out <report.md>
```

Add `--no-feedback` to skip the employer feedback pass.

## Steps

1. **Pick the CV.** A job CV by its job id (`JOB-…`), a generic CV by its setup id (`SETUP-…`), an approved or sent version with `--revision N` (see `cvs/versions/`), or any Markdown CV file with its posting. Ask only if the user's words fit more than one.
2. **Run the critique.** It takes a few minutes (two Opus calls: the rules, then the employer feedback). It writes `cvs/critiques/CRITIQUE-<id>-r<revision>.md` for a data-folder CV and prints the score, the five parts and the fixes.
3. **Report.** Give the score, the three fixes, and the parts that scored lowest, each with its quoted line. Then the employer feedback items that apply and are weak or missing, each marked *fix in CV* (`kind: cv`) or *career fact* (`kind: career`: a fact of the user's career, which the CV can only show better, never hide). Keep it short; offer the full report path.
4. **Talk it through.** When the user disagrees with a feedback finding, say which item it came from, its source and scope; if the item itself is wrong or too wide, suggest changing it in the doc (see "Add employer feedback"). When the user disagrees with a score, say which rule it came from and what the rule asks. Note their view: if it is about the rule itself, suggest changing the rule in `apps/cv-letters/src/critique.ts` and the "CV critique rules" doc, and adding their part ratings to Career Tracker's `evals/critique.toml`.
5. **Fixing.** Hand the fixes the user wants over to the `cv-edit` skill: it changes the draft, saves it and runs the review again. Changing a Claim's wording in the bank means the `bank-wording` skill. A fix that needs a fact the bank lacks (how something was done, the company's stage) means the `bank-claim` skill first. Do not edit the draft file or the bank from this skill.

## Add employer feedback

When the user shares a rejection with reasons (or other feedback from an employer or recruiter):

1. Read `<data folder>/cv-letters/cv-feedback.md` (create it with a `# CV feedback` heading if it is missing). Look for items that already say the same: then add the new source to that item instead of a new one.
2. Draft one item per reason, in plain words, as what the employer wants to see. Keep the employer's own point; do not add reasons they did not give.
   - `scope`: `all` when the reason holds for any job the user applies to (specific "how", breadth); otherwise the kind of job or company it came from, in plain words ("product companies and early-stage startups"). When unsure, ask the user.
   - `kind`: `cv` when better wording can meet it; `career` when it is about the user's career itself (tenure, consulting, company stage).
   - `source`: the employer and the date.
3. Show the items and ask: "Add these to the CV feedback doc?" Write only what the user approves, with the next free `F<n>` ids.

Format of one item:

```markdown
## F1 · Specific "how"
- source: Ashby rejection, 2026-12-10
- scope: all
- kind: cv
Each achievement says what the candidate did personally and how, not only the result.
```

## Rules in short

Top: headline fits the job and never claims a level above the job title (code sets T1 to 0); Summary leads in 2–4 sentences, not a list of titles; contact without unneeded relocation lines.
Skills: no self-rating; about 7 focused lines; every item the job needs is shown in a role.
Recent roles: open with scope or the most relevant work; achievements, not duties; about half measured; active verbs and the user's own part; why it mattered; 3–8 lines of 1–2 printed lines; senior scope for senior jobs; no vague scale words.
Earlier roles: condensed; the kept lines serve the job.
Whole CV: must-haves shown in roles; the employer's domain; each fact in its place and once; 1–2 pages; consistent dates and headings; no spelling or grammar errors (an error caps the score at 6).
Employer feedback: the items in `cv-letters/cv-feedback.md` whose scope fits the job; no score.
