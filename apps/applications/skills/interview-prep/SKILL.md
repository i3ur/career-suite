---
name: interview-prep
description: >-
  Write a versioned interview prep pack from a JD and the evidence bank.
  Use when the user says interview-prep, Prepare for the interview, or
  asks to prepare for an interview.
disable-model-invocation: true
---

# Interview prep

Write one versioned pack for one tracker row. Cite bank IDs. The pack is private. It is not a CV and not a sendable Artifact.

## Inputs

A tracker row id. The dashboard writes it into `applications/<slug>/interview-prep-request.md`. A company folder plus role is enough when the row id is the one `applications/tracker.json` already uses.

## Rules

- The bank ids in the pack are for the user. Keep them out of anything said or sent.
- Never credit the person with a customer's decision or a team's work. Each fact says who did it and what the person's part was.
- Keep unanswered questions in the pack, not in the bank. A new fact goes through `bank-claim`.
- Leave old packs, `accepted`, CV files, and `interview-prep*.md` files outside `interview-packs/` in place.

```
- [ ] 1. Run `npm run --silent applications:prep -- init --row-id <id>` (`--new-version` for fresh work)
- [ ] 2. Read the pack. If it has no requirement list, ask the user whether to save the job and make one (`job-reqs`), then run `init --new-version`
- [ ] 3. Settle every `- [ ]` line under "Requirements and facts"
- [ ] 4. Update "Gaps" and "Interview-ready answers" to match
- [ ] 5. Report the pack path and the gaps
```

With a current fit check, the pack takes each requirement's facts and verdict from it, and the lines are already `[x]`. Without one, the pack only finds facts that share words with the requirement. A fit check calls a model, so ask the user before you run `job-fit`.

To settle a line in step 3, search the bank for a better fact when the shown ones do not fit. Then remove the facts that do not fit and replace the status with `- [x] Strong`, `- [x] Partial` or `- [x] Gap`. "No match found" is not a gap until you have searched the bank, and "Words not found in the bank" shows where a possible match may hide one. A nice-to-have line with no fact is a talking point.

"Duties to expect questions about" lists the saved job's duties, which no check rates. Name the ones the bank has no fact for when you report the gaps.

Done when the pack has no `- [ ]` line, "Gaps" lists each Must-have marked Gap or Partial, and every story answers a requirement.

`init` writes `applications/<slug>/interview-packs/<role-slug>/vN.md` and a `latest` pointer. A second `init` leaves the current file in place, with your edits. `init --row-id <id> --new-version` writes the next version from the bank and does not carry your edits forward.

## Dashboard

**Prepare for the interview** opens the preparation page and writes nothing. **Generate pack** there calls the same `init`: it creates v1 when there is no pack, and never passes `--new-version`. **Copy prompt** gives the prompt with the command above.

This skill does not build the interview page.
