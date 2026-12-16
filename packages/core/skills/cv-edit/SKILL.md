---
name: cv-edit
description: Change a job's CV draft, save it and review it again, one section or the whole CV. Use when the user asks for changes to a CV draft or to one of its sections (headline, Professional Summary, Skills, Professional Experience), wants to fix review findings (code findings or judge flags), or goes on from cv-draft.
---

# Edit the CV

You change an **edit file** in a scratch folder; `draft save` checks it and writes the draft. The user is not a native English speaker: use plain, short sentences, and ask about facts, not English wording.

Run commands from career-suite as `npm run --silent cv -- <command> --json`; `npm run cv` with no command lists them all. First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Steps

1. **Find the draft.** Match the user's words to a job in `npm run --silent jobs -- list --json` (ask only if several or none fit). Run `draft show <JOB-id> --json` and keep its `review` for step 7. No draft yet (`status: 404`): hand over to `cv-draft`.
   Done: you have the job id and the draft's `revision`.
2. **Get the changes.** Take every change in the user's message. Read the guide for each section it touches, and only those:

   | Section | Guide |
   | --- | --- |
   | Headline, descriptor, Professional Summary (`summary.<n>`) | [SUMMARY.md](SUMMARY.md) |
   | Skills (`skills.<n>`) | [SKILLS.md](SKILLS.md) |
   | Professional Experience: role bullets (`role.<ROLE-id>.<n>`) | [EXPERIENCE.md](EXPERIENCE.md) |
   | Projects, "Earlier roles" | [SECTIONS.md](SECTIONS.md) |

   A fact the job does not allow yet: read [CLAIMS.md](CLAIMS.md).
   Done: each change is clear, or you asked the user about it.
3. **Make the edit file.** `draft show <JOB-id> --edit > <scratch>/edit-<JOB-id>.json`, with `<scratch>` your scratch folder or `mktemp -d`, outside the data folder.
4. **Change the edit file**, only as the user asked. You may change, move, delete or add lines, and change `headline` and `descriptor`.
   - A line is `{ "text", "claims" }`. A reworded line keeps its Claim ids, and its words come from those Claims: `claims[<id>].wordings` in `draft show --json`, or `bank show <CLM-id>`. An approved wording word for word is the safest line.
   - A line cites only Claims with `allowed: true`; a Summary line may also cite one with `summary: true`. A draft with `selection: "agent"` lists every CV-eligible Claim as allowed, so it needs no `claim add`.
   - Every role id stays in `roles`: a role left out loses all its bullets. Roles, their headings and dates are fixed.
   - A fact no cited Claim states (a tool, number, employer, title, scope word) needs a new Claim from the user's own words first (`bank-claim`). Say so and leave the line out.
   - A Claim's wording changed for every CV, not only this one, belongs to `bank-wording`.
5. **Show the change.** By section, each changed line as old → new; name deleted, moved and added lines, with the Claims a new line cites.
6. **Save.** `draft save <JOB-id> --file <scratch>/edit-<JOB-id>.json`, one save for all changes from one message.
   - Saved: say the new `draft.revision`; show `issues` at level `error` and warnings `wording-not-approved` and `no-claim`, each with `at` and `message`.
   - `status: 409`: someone saved meanwhile. Read the draft again, tell the user, and redo the change from step 3 on the new revision.
   - `status: 400`: show `error`, fix the edit file, save again; ask first if the fix changes what the user asked for. A Claim the job does not allow: see [CLAIMS.md](CLAIMS.md).
7. **Review.** Ask: "Is the draft ready for review, or more changes first?" More changes: step 2. Ready: say it takes about a minute (one Opus call), then run `review <JOB-id>`. Show it as `cv-draft` does (its step 7): code findings (`review.code`, they block approval), judge flags (`review.judge`), errors in `issues`, `unused`, and `next`. Check `review.revision` equals `draft.revision`, and name the findings from step 1's review that are gone.
8. **Fix findings.** A finding's `at` names its section: read that section's guide (step 2). Propose a fix for each code finding and make it (steps 3–6) after the user's yes; for a `not-in-fit` finding, see "Kept Claims" in [CLAIMS.md](CLAIMS.md). For a judge flag, propose a fix, or tell the user they can accept it when approving in `cv-export`.
9. **Offer a critique.** After a review with no code finding, ask: "Do you want to run a critique?" Yes: `cv-critique`.
10. **Hand over.** Done when the user says the draft is good, the latest review has no code finding, and its revision is the draft's: hand over to `cv-export`, where the user approves.

## Guardrails

- The draft changes only through `draft save` (and `claim add` / `claim remove`). A hook blocks Edit and Write in the data folder's `cvs/`; write nothing there from Bash.
- Pass `--confirmed-by-user` only to `claim add`, and only after the user's yes in chat for that Claim.
- Every fact in a line comes from the Claims it cites.
