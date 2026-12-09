---
name: bank-intake
description: Start an empty Evidence Bank from the user's own material. Reads a CV, resume or any text about the user, asks about what is missing, and writes Roles and Claims from what the user confirms. Use when the bank is empty or nearly empty, when the user gives a CV, resume or text about themselves, or when the user gives a job description and the bank has no Claims. Comes before the apply flow.
---

# Bank intake

Build the first Evidence Bank from the user's own words. There is no demo data: a bank is worth something only when every fact in it is the user's. You read, ask and draft; the user confirms every fact.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never which English word fits.

A Claim is evidence: write only what the user told you or what their own document says and they confirmed. Never guess, never fill a gap with what "people in that role usually do", never take facts from a job posting.

Run commands from career-suite.

```
npm run --silent data-root -- --json
npm run --silent bank -- stats --json
npm run --silent bank -- new role --from <file.json> [--dry-run] --json
npm run --silent bank -- new claim --from <file.json> [--dry-run] --json
npm run --silent bank -- check
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: say so in one line. Ask if the user already has a data folder; if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If not, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) and then the same pointer.
- `folder-missing`: show the path (see `source`) and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Never make a folder or write `.career-data` without the user's yes. Do not go on until the state is `ok`.

## Two ways in

Run `bank stats --json`. Look at `byKind.claim` and `byKind.role`.

**A. The user gives a CV, resume or text about themselves** (a file, a link or pasted text). Do steps 1–6.

**B. The user gives a job description and the bank has no Claims.** Say in one line: "Your bank is empty, so I cannot check a fit yet. I will ask you about your work first." Save the JD as usual (`job-create-jd`) so it is not lost, then ask the user for a CV or text (way A), or go straight to the interview (step 3, starting with the job's must-haves as topics to ask about, never as facts). After the bank has Claims and wordings, go back to `job-reqs` and `job-fit`.

If the bank already has Claims, do not start over: ask what is new, and add only that (`bank-claim` for one story).

## Steps

1. **Take the material.** Read the file or text. Copy a file or the pasted text into `<data folder>/bank/sources/<YYYY-MM-DD>-<name>.md` (a PDF: extract the text first, `pdftotext`). Claims may cite it in `sources`. It holds personal data: tell the user it stays in the data folder, never in career-suite.
2. **List what you found, as questions, not as facts.** Show a short list: jobs (employer, title, dates), projects, skills, education, languages, contact. Mark each line "from your CV". Ask: "Is this right? What is wrong or missing?" The user corrects. Nothing is written yet.
3. **Interview for what is missing.** One or two short questions at a time. Start with the newest job. For each job, ask only what the material lacks:
   - Dates and place; the real title on the contract.
   - What did you do yourself, and what did the team do?
   - One or two results: what changed? Numbers only if the user knows them; never ask them to guess.
   - Which tools and skills, and how much (tried it, used it in real work, used it a lot, taught others).
   - Personal projects, education, languages, contact lines for the CV header.
   - Do not ask about everything at once. Stop at what a CV needs; the user can add more later (`bank-claim`).
   If an answer is vague ("worked on backend stuff"), ask for one concrete thing: what, where, when. If the user has none, write nothing for it.
4. **Write Roles first.** One Role per job. Show it, ask "Do I add this?", then write the input file in your scratchpad and run `bank new role --from <file> --dry-run`, then without `--dry-run`:
   ```json
   { "employer": "Example Corp", "title": "Backend Engineer", "start": "2021-03", "end": "present", "location": "Berlin" }
   ```
   Code picks the id (`ROLE-<EMPLOYER>-<start year>`). Two Roles with the same employer and start year need a `key`.
5. **Write Claims.** One fact per Claim, as in `bank-claim` (read its step 5 and "Input file" section; the rules are the same): `statement` in plain words with only the user's facts and every qualifier they gave; `links` to the Role; `visibility` `public_cv` unless the user says otherwise; at least one core `role_tags` entry; `level` only for skills and only from the facts. The note's body holds the user's own words, quoted. For each Role also write the title, dates and location Claims the draft heading uses, with `topic` `TITLE`, `DATES` and `LOCATION` (ids `CLM-<EMPLOYER>-TITLE-01`). Profile facts (name, contact, citizenship, education, languages) are `type: profile`, with `role_tags` of one core tag plus `identity`, `contact`, `education` or `language`; contact and identity are `application_only`. Show a few Claims at a time ("Do I add these?"), write on the user's yes with `bank new claim --from <file>`. If the command lists problems, fix the input; it writes nothing while there is a problem.
6. **Check and hand off.** Run `bank check`. Then say: "The Claims have no wording yet, so a CV cannot use them." Go to `bank-wording` for the new Claim ids; the user approves each wording. When done, offer the next step: give a job description (`apply`), and the fit and CV draft follow.

## Rules

- Never write a Claim from a guess, from the job posting, or from a generic list for a role. Only from facts the user confirmed in this conversation or in their own document.
- Never write `wording` or `approved` here. Approval is the user's, in `bank-wording`.
- Never write bank files by hand: only through `bank new role`, `bank new claim` and `bank fmt`.
- Do not commit in the data folder unless the user asks.
