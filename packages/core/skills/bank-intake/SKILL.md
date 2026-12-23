---
name: bank-intake
description: Start an empty Evidence Bank from the user's own material. Reads a CV, resume or any text about the user, asks about what is missing, and saves the records the user confirms. Use when there is no bank yet or it is nearly empty, when the user gives a CV, resume or text about themselves, or when the user gives a job description and the bank has no Claims. Comes before the apply flow.
---

# Bank intake

Build the first Evidence Bank from the user's own words. There is no demo data: a bank is worth something only when every fact in it is the user's. You read, ask and draft; the user confirms every fact.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never which English word fits.

Run commands from career-suite. First run `npm run --silent data-root -- --json` and read `state`:

- `no-bank`: a new data folder. This skill makes the bank, in the folder `bankDir` names.
- `ok`: run `npm run --silent bank -- stats --json`. When it has no Claims (contributions, outcomes, decisions and so on are 0), go on here. Else do not start over: ask what is new and add only that (`bank-claim`).
- Anything else: follow "First, find the data folder" in the `apply` skill. Never start a bank over one that cannot be read.

## Two ways in

**A. The user gives a CV, resume or text about themselves** (a file, a link or pasted text). Do all steps.

**B. The user gives a job description and the bank has no Claims.** Say in one line: "Your bank is empty, so I cannot check a fit yet. I will ask you about your work first." Save the JD as usual (`job-create-jd`) so it is not lost. Then ask for a CV or text (way A), or go to step 3, with the job's must-haves as topics to ask about, never as facts.

## Steps

1. **Take the material.** Read the file or text (a PDF: `pdftotext`). It becomes a Source in the first batch, with its text in the body. Tell the user it stays in the data folder, never in career-suite.
2. **List what you found, as questions.** A short list: jobs (employer, title, dates), projects, skills, education, languages, contact. Ask: "Is this right? What is wrong or missing?" An old CV can be wrong, so nothing is written yet.
3. **Ask for what is missing.** One or two short questions at a time, newest job first: the real title and dates; what the user did and what the team did; one or two results, with numbers only if the user knows them; which tools, used for what. A vague answer ("worked on backend stuff"): ask for one concrete thing. Stop at what a CV needs; more can come later (`bank-claim`).
4. **Save the first batch: the Person, the Source and the Roles together.** A new bank needs the Person and at least one Source in one proposal. The Person record holds name, contacts, education, credentials and languages. Draft, preview, ask and save as in steps 5–7 of [bank-claim](../bank-claim/SKILL.md).
5. **Save the Claims.** A few at a time, for one Role, as in steps 5–7 of `bank-claim`. Each batch has its own preview and its own yes.
   Done: `bank check --strict` has no error, and every fact the user confirmed is saved.
6. **Hand off.** Say: "A CV prints only texts you approved. Shall I write them now?" (`bank-wording`). Then offer the next step: a job description (`apply`).

## Rules

- Save only facts the user confirmed in this conversation. Never take one from a job posting or from a generic list for a role.
- Write the bank only through `preview` and `apply`, never by hand.
- Do not commit in the data folder unless the user asks.
