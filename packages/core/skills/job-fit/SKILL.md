---
name: job-fit
description: Check a saved job against the Evidence Bank, show strong / partial / gap per requirement, and give a short verdict so the user can decide whether to apply. Use after job-reqs, or when the user asks how well they fit a saved job, or what its gaps are. Steps 2–3 of the apply flow.
---

# Job fit

Show how the bank covers each requirement of a saved job, then give a short verdict. The user decides whether to apply. You do not decide for them.

The ratings come from a separate model call in code (`jobs check`), not from you. Do not rate lines yourself, and do not change a verdict. If you think a verdict is wrong, say so and say why; the fix is a new Claim (`bank-claim`) or a fixed requirement line (`job-reqs`), then a new check.

The user is not a native English speaker. Use plain, short sentences.

Run all commands from career-suite:

```
npm run --silent jobs -- show <JOB-id> --json
npm run --silent jobs -- check <JOB-id> --json
npm run --silent jobs -- gaps <JOB-id> --json
npm run --silent bank -- show <CLM-ID>
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes.

## Steps

1. **Get the fit.** Run `jobs show <JOB-id> --json`.
   - No `fit`, or `fit.stale: true` (the list changed after the check), or the user asks for a new check (for example after adding Claims): run `jobs check <JOB-id> --json`. It takes a minute or two; say so first. Its output has the same `job` and `fit`, and `gaps` (which gap files it wrote or removed).
   - A fresh fit from `job-reqs` in this conversation, with no fixed lines after it (`fit.stale: false`): use it, do not check again.
2. **Show the fit.** First a link to the fit file: a Markdown link with the absolute path `<data folder>/fits/FIT-<job id without JOB->.md`. Then one line per requirement, in list order: id, must or nice, verdict, the requirement, and the reasoning in one short sentence. Group nothing; keep the order. Mark the verdicts clearly: **strong**, **partial**, **gap**. Show Claim ids only if the user asks; `bank show <CLM-ID>` prints a Claim. A cited id that `bank show` does not find was removed from the bank after the check: say so, and offer a new check.
3. **Give the verdict.** Three to five short lines, from the fit only:
   - Must-haves: how many are strong, partial, gap (for example "6 of 8 must-haves strong, 1 partial, 1 gap").
   - Main risks: the must-have gaps and partials, by name. Nice-to-have gaps are a small risk; name them only if there are many.
   - If the posting states few requirements (the summary says so), say that the fit says little.
   - End with the question: "Do you want to apply?" Do not answer it for the user. You may say which risks an interviewer would ask about.
4. **The user decides.**
   - **Yes**: hand over to the next step (in `apply`: a story behind a gap, then the CV).
   - **No**: stop. Say where the gaps are: every gap and partial line is already in the learning list, one file per line in `gaps/` of the data folder (`GAP-<job>-R<n>.md`); `jobs gaps <JOB-id>` lists them. Nothing more to write. There is no command yet to record "not applying" for the job; say so in one line.
   - **Not sure**: answer questions about single lines. For a gap the user thinks is wrong, ask what they did (facts: what, when, their part). If the user has a story, go to `bank-claim`: it decides whether the story is real evidence, adds the Claim, and comes back here for a new check.

## Tuning

- How the agent talks (order, verdict wording): this file.
- How lines are rated: the model prompt in `rules.md` next to this file. Code reads it word for word (`services/gap-checker/src/report.ts`). After a change, update the prompt hashes in `services/gap-checker/test/rules.test.ts`, then check a few saved jobs again and compare their fits with the old ones.
- The JSON schema and its field descriptions stay in `report.ts`.

## Rules

- Never edit fit or gap files by hand. Never close a gap for the user (`status: closed` is the user's choice).
- Do not commit in the data folder unless the user asks.
