---
name: bank-claim
description: Add or correct confirmed career evidence from the user's account. Use after job-fit when the user says a gap or partial line is wrong, has a story for it, or asks to add a fact to the bank.
---

# Bank claim

Turn the user's story into confirmed records in the Evidence Bank. The bank holds evidence: write only what the user tells you, never a guess. You ask for the facts and draft the records; code checks and writes them.

Run commands from career-suite: `npm run --silent jobs|bank -- <command>`; with no command, each prints its usage. Below, `<bank>` means `bankDir` from `npm run --silent data-root -- --json`. If its `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

Read the [record examples](../../../../docs/bank-v3/bank-v3-schemas.md) and the [proposal contract](../../../../docs/bank-v3/bank-v3.md#confirm-and-maintain-records) before you draft. Keep proposals and previews in your scratch folder, outside the bank and outside career-suite.

## Steps

For a gap in a fit, do all steps for one gap before the next.

1. **Pick the subject.** Take the line or fact the user names. If they name none, run `jobs gaps <JOB-id> --json`, list the must-have gaps and partials in one line each, and ask which one has a story. A job requirement gives you a question, never evidence.
   Done: you have one requirement line, or one fact to add or correct.
2. **Look in the bank first.** Search `<bank>` for the key words, also under other names, and read a record with `bank show <ID>`. The bank says it already: show the record, say "The bank has this. The check may have missed it.", and offer a new check (`job-fit`). It says part of it: ask only for the missing facts.
   Done: you know which records exist for this work.
3. **Ask the facts.** One or two short questions at a time, five at most per gap. Skip what the user already said.
   - What did you do yourself, and what did the team or the customer do?
   - Where: at which job, or in a personal project?
   - When: which year, and for how long?
   - How big: users, team, size, time. Only numbers the user knows. A missing number is fine.
   - What changed, how was it measured, and did it reach production?
4. **Decide: real evidence or not.** Say "This is not real evidence. Leave the gap." and write nothing when the user only read about it or plans to learn it, when someone else did the work, or when they cannot tell one concrete fact. A near skill is partial at best: record what the user did, not the requirement.
5. **Draft the records.**
   - Keep the user's own words in a Source: a new `conversation` Source, or the document they gave. Never polish them.
   - One fact per Claim. Split Claims by who acted and by result: the user's work is a Contribution, what changed is an Outcome. `attribution` says who did it and what the user's part was.
   - Keep every estimate, limit and doubt (about, prototype, partial, unknown). No new tool, title or scope word. Copy numbers as the user said them.
   - Link the Role, Project, Engagement or Skill it belongs to.
   - Record facts only: no document or application, no judgement of who may see it, no password or other secret.
   - **A correction** keeps the record's ID and its entry keys, with the full record under `update`; Git keeps the earlier text. A fact that changed over time keeps its dates. **A deletion** needs every link to that record resolved in the same batch.
6. **Preview and ask.** Run `bank preview --bank <bank> --from FILE`. Show the user the exact facts, their own words, who did what, dates, links and affected records, in plain language. Name every deletion and replacement. Then ask: "Do I save this?" Stop on no answer or a no.
7. **Save.** Only after a clear yes to that exact preview: `bank apply --bank <bank> --from FILE --preview TOKEN --confirmed-by-user`, with the token from step 6. After a correction or a stale preview, go back to step 6 and ask again. After an interruption, follow [the recovery steps](../../../../docs/bank-v3/bank-v3.md#publication-and-recovery) before any other write.
   Done: `bank check --strict` has no error, and you told the user the saved IDs and the questions still open.
8. **Hand off.**
   - A CV prints approved Wordings only: offer `bank-wording` for the new or changed records. A changed fact ends the approval of every Wording that cites it.
   - For a gap: check the fit again with `job-fit`, and show the line before and after.
   - When the job has a CV draft, ask: "Update the CV for this job?" Yes: `cv-edit`, for this job only.

## Rules

- Never write from a guess, from the job posting, or from what "people in that role usually do".
- Write the bank only through `preview` and `apply`, never by hand. A bank that cannot be read needs a look first: never start a new one over it.
- Never close a gap file (`status: closed` is the user's choice).
- Do not commit in the data folder unless the user asks.
