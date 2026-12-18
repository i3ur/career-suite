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

Check `npm run --silent bank -- stats --json`. For `evidence-bank/3`, run `npm run applications:prep -- init --row-id <id>`. Keep old packs intact. Use `--new-version` for fresh work. The saved pack contains private preparation and public answers. Keep supporting IDs and restrictions private. Never credit the person with a customer's decision or a team's implementation.

For a restricted answer the person can run `npm run applications:prep -- answers --row-id <id>` locally and select the permitted details for that interview. Never save the output or reuse permission. Keep unanswered questions outside the bank. Stop here for v3. The remaining instructions apply to v2.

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

**Prepare for the interview** calls the same `init`. The first click creates v1 when `latest` is missing and opens the pack. The copied prompt is the command above. The click does not pass `--new-version`.

This skill does not build the interview page.
