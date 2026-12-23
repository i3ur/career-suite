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

## Bank v3

Check `npm run --silent bank -- stats --json`. For `evidence-bank/3`, follow this section only. The remaining sections apply to v2.

Rules:

- The bank ids in the pack are for the user. Keep them out of anything said or sent.
- Never credit the person with a customer's decision or a team's work. Each fact says who did it and what the person's part was.
- Keep unanswered questions in the pack, not in the bank. A new fact goes through `bank-claim`.
- Leave old packs, `accepted` and CV files in place.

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

## Hard rules

- Cite Claim, Story, and Question IDs that exist in `bank/`.
- Reuse a Claim's `wording`. Reuse Story `summary`. Leave the Story body in the bank.
- Every Claim in `bank/claims/` is confirmed; only Claims with `visibility: public_cv` go on a CV.
- `interview_only`, `private`, weakness Claims (role tag `weakness`), and this company's `application_only` Claims may appear in the pack.
- When the pack says `From the saved job jobs/<JOB-id>.md`, its bullets are the job's requirement list, grouped by need. Only a Must-have item with no eligible Claim is a GAP: add one Question (`bank/review/questions/Q-…`) unless one already covers it, and cite its ID. Nice-to-have items with no Claim get `talking point: no Claim`. Without a saved job the pack quotes the JD headings; there, a bullet with no eligible Claim is a GAP, but ask the user whether to save the job and make its list first (see `job-reqs`), then run `init --new-version`, so that benefits and attitude lines do not become Questions.
- Leave `interview-prep.md` and `interview-prep-*.md` outside `interview-packs/` in place.
- Leave `accepted` and CV files in place. Read them for context. Wording comes from the bank.

## Workflow

```
- [ ] 1. Run `npm run --silent applications:prep -- init --row-id <id>`
- [ ] 2. Read the pack, the JD it names, and the accepted CV path it names
- [ ] 3. Replace every Mapping `unfilled` with Claim or Story IDs, or `GAP` plus a Question ID
- [ ] 4. Add Questions for GAPs that no open Question already covers, then `npm run bank -- check`
- [ ] 5. Report the pack path and the GAP ids
```

1. Done when the command prints `pack_path` and that file exists.
2. Done when every fact you will write is an ID already in the pack or the bank.
3. Done when the Mapping block has no `unfilled` line.
4. Done when the validator exits 0.
5. Done when the path and GAP ids are in the reply.

`init` writes `applications/<slug>/interview-packs/<role-slug>/vN.md` and a `latest` pointer. A second `init` leaves the current file in place, including a filled Mapping. The next version is `init --row-id <id> --new-version`. That writes a new file from the bank and does not carry the filled Mapping forward.

## Dashboard

**Prepare for the interview** opens the preparation page and writes nothing. **Generate pack** there calls the same `init`: it creates v1 when there is no pack, and never passes `--new-version`. **Copy prompt** gives the prompt with the command above.

This skill does not build the interview page.
