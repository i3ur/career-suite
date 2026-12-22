---
name: job-fit
description: Check a saved job against the Evidence Bank, show strong / partial / gap per requirement, and give a short verdict so the user can decide whether to apply. Use after job-reqs, or when the user asks how well they fit a saved job, or what its gaps are. Steps 2–3 of the apply flow.
---

# Job fit

Show how the bank covers each requirement of a saved job, then give a short verdict. The user decides whether to apply. You do not decide for them.

The ratings come from a separate model call in code (`jobs check`), not from you. Do not rate lines yourself, and do not change a verdict. If you think a verdict is wrong, say so and say why; the fix is a new Claim (`bank-claim`) or a fixed requirement line (`job-reqs`), then a new check.

Run commands from career-suite: `npm run --silent jobs|bank -- <command>`; with no command, each prints its usage.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Bank v3

Check `npm run --silent bank -- stats --json`. With `evidence-bank/3`, use `jobs show` and `jobs check`. Recheck stale results, including changes to evidence or disclosure. Use `fit.lines[].citations` with each record ID and optional field path. The file is `fits/v3/FIT-<job suffix>.json`. A Gap means insufficient evidence available for this check. It says nothing about ability.

Use public evidence by default. For restricted evidence the person selects individual fields in the local UI or interactive `jobs check <id> --review`. Never reuse that decision. Keep private details local. Skip the v2 Wording, Claim count and file path instructions below. A fresh Fit can guide the v3 `cv-draft` skill.

## Steps

0. **Is the bank empty?** Run `npm run --silent bank -- stats --json`. When `byKind.claim` is 0, do not run the check: every line would be a gap. Say "Your bank is empty, so I cannot check the fit yet" and go to `bank-intake`. Come back here when the bank has Claims with approved wordings.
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
- How lines are rated: the model prompt in `rules.md` next to this file. Code reads it word for word (`services/gap-checker/src/report.ts`). After a change, update the prompt hashes in `services/gap-checker/test/rules.test.ts`, run `npm run gap-checker:eval`, then check a few saved jobs again and compare their fits with the old ones.
- The JSON schema and its field descriptions stay in `report.ts`.

## Rules

- Never edit fit or gap files by hand. Never close a gap for the user (`status: closed` is the user's choice).
- Do not commit in the data folder unless the user asks.
