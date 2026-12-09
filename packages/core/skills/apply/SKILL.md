---
name: apply
description: Walk a job application from "I found an opening" to "I sent it", one step skill at a time. Use when the user wants to apply for a job, gives a job posting or link and wants to go on with it, or asks what the next step of an application is.
---

# Apply for a job

The whole flow, in order. Each step has its own skill; this one says which comes next, and when to stop or skip. Do one step at a time and finish it before the next. Tell the user in one line which step you start.

Approvals are the user's only: wordings, the CV, the letter, and what was sent. Never approve for the user, and never write an `approved` field by hand. The user submits the application on the employer's site; you never do.

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes. The step skills point here when the state is not `ok`.

## An empty bank

Run `npm run --silent bank -- stats --json`. When `byKind.claim` is 0, the bank is empty and no fit can be checked. Say so in one line and go to `bank-intake`: the user gives a CV, resume or text about themselves, or you interview them. Save the job first if the user gave one (step 1a). After intake and `bank-wording`, go on with step 1b.

## The steps

| # | The user | You | Skill |
| --- | --- | --- | --- |
| 0 | Gives a CV, resume or text about themselves, or answers questions (only when the bank is empty or new facts are needed) | Read it, interview for what is missing, write Roles and Claims | `bank-intake`, then `bank-wording` |
| 1a | Gives an opening (link or text) | Write the job description file, give its link | `job-create-jd` |
| 1b | — | Save the job, make its requirement list, give the job file's link (original posting and list found, apart) | `job-reqs` |
| 2 | Checks the list, fixes wrong lines | Fix the list; then check the fit: strong / partial / gap per line | `job-reqs`, then `job-fit` |
| 3 | Decides: apply or not | Give a short verdict: must-haves covered, main risks | `job-fit` |
| 4 | Tells the story behind a gap, only if real | Add a Claim and a note, check the fit again | `bank-claim` |
| 5 | Approves each wording | Propose wordings, stamp them | `bank-wording` |
| 6 | "Make the CV" | Draft from the fit, run the review | `cv-draft` |
| 7 | Asks for changes; maybe a critique | Edit; review again until the user is happy | `cv-edit`, `cv-critique` |
| 8 | Approves the CV | Save the version, export PDF and DOCX | `cv-export` |
| 9 | Says why this company, if a letter is needed | Save the motivation in the user's words; write and review the letter; the user approves; export | `letter` |
| 10 | Submits on the employer's site | Nothing | — |
| 11 | "I sent it", names the application | Mark the CV and letter as sent, linked to the application folder | `mark-sent` |
| later | Wants to see what sent CVs teach | Propose new first wordings; accept or decline on the user's yes | `cv-learn` |

## When to stop or skip

- **Step 1a**: the link cannot be read and the user has no text: stop. A JD file for this job exists already: skip to 1b with it.
- **Step 2**: go on only when the user says the requirement list is right.
- **Step 3**: the user says no: stop. The gaps are already in the learning list (`gaps/` in the data folder); `job-fit` says this. The user is not sure: answer questions, then ask again. Never decide for the user.
- **Step 4**: skip when the user has no real story behind a gap, or wants to apply as is. Never write a Claim from a guess; only from facts the user tells you. `bank-claim` says when a story is not real evidence. After new or merged Claims: step 5 for each printed Claim that has no approved wording now, then `job-fit` again before step 6.
- **Step 5**: skip when no Claim the CV will use is missing a wording or has a changed one. Otherwise the CV cannot use those Claims.
- **Step 7**: the critique (`cv-critique`) runs only on the user's yes. After a review with no code finding, `cv-edit` asks: "Do you want to run a critique?" The user can also ask for it at any time.
- **Step 9**: skip when the user says no letter is needed. `letter` asks; never skip it on your own. The motivation is the user's words: never invent a reason.
- **Step 11**: only when the user says it was sent. Marking sent needs the user's yes for those revisions.
- **Learn**: after step 11, only when there are open proposals and the user wants to look. The bank changes only on the user's yes.

The user can start at any step ("I saved the job already, check the fit"). Find the job with `npm run --silent jobs -- list --json` and go on from there.

Do not commit in the data folder unless the user asks.
