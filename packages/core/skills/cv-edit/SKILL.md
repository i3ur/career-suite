---
name: cv-edit
description: Change a job's CV draft, save it and review it again. Use when the user asks for changes to a CV draft, wants to fix review findings (code findings or judge flags), or goes on from cv-draft.
---

# Edit the CV

You change an **edit file** in a scratch folder; `draft save` checks it and writes the draft. The user is not a native English speaker: use plain, short sentences, and ask about facts, not English wording.

Run commands from career-suite as `npm run --silent cv -- <command> --json`; `npm run cv` with no command lists them all. First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Steps

1. **Find the draft.** Match the user's words to a job in `npm run --silent jobs -- list --json` (ask only if several or none fit). Run `draft show <JOB-id> --json` and keep its `review` for step 7. No draft yet (`status: 404`): hand over to `cv-draft`.
   Done: you have the job id and the draft's `revision`.
2. **Get the changes.** Take every change in the user's message. A fact the job does not allow yet: read [CLAIMS.md](CLAIMS.md). Projects or "Earlier roles": read [SECTIONS.md](SECTIONS.md). Role bullets or Skills lines: read [LINES.md](LINES.md).
   Done: each change is clear, or you asked the user about it.
3. **Make the edit file.** `draft show <JOB-id> --edit > <scratch>/edit-<JOB-id>.json`, with `<scratch>` your scratch folder or `mktemp -d`, outside the data folder.
4. **Change the edit file**, only as the user asked. You may change, move, delete or add lines, and change `headline` and `descriptor`.
   - A line is `{ "text", "claims" }`, and `claims` lists its citations: a record (`CONTRIBUTION-…`) or one field of it (`ROLE-….title`). A reworded line keeps its citations. The safest line is one from `availableWordings` in `draft show --json`, word for word, with all its `claims`.
   - A line cites only facts with `allowed: true`; a Summary, headline or descriptor line may also cite one with `summary: true`. A draft with `selection: "agent"` may cite every fact, so it needs no `claim add`, but a new role or project line there must be an approved Wording.
   - A headline or descriptor that states a fact cites it in `headlineCitations` or `descriptorCitations`.
   - Every role id stays in `roles`: a role left out loses all its bullets. Roles, their headings and dates are fixed.
   - A fact no cited Claim states (a tool, number, employer, title, scope word) goes into the bank first, from the user's own words (`bank-claim`). Say so and leave the line out.
   - A text to use on every later CV is a Wording: `bank-wording`.
5. **Show the change.** By section, each changed line as old → new; name deleted, moved and added lines, with the facts a new line cites.
6. **Save.** `draft save <JOB-id> --file <scratch>/edit-<JOB-id>.json`, one save for all changes from one message.
   - Saved: say the new `draft.revision`; show `issues`, each with `at` and `message`.
   - `status: 409`: read `error`. "New experience selections use approved Wordings": see [LINES.md](LINES.md). "The Draft changed": someone saved meanwhile. Read the draft again, tell the user, and redo the change from step 3 on the new revision.
   - `status: 400`: show `error`, fix the edit file, save again; ask first if the fix changes what the user asked for. A fact the draft may not cite: see [CLAIMS.md](CLAIMS.md).
7. **Review.** Ask: "Is the draft ready for review, or more changes first?" More changes: step 2. Ready: say it takes about a minute (one Opus call), then run `review <JOB-id>`. Show it as `cv-draft` does (its step 7): code findings (`review.code`, they block approval), judge flags (`review.judge`), `unused`, and `next`. Check `review.revision` equals `draft.revision`, and name the findings from step 1's review that are gone.
8. **Fix findings.** Propose a fix for each code finding and make it (steps 3–6) after the user's yes; for a `not-in-fit` finding, see "Kept evidence" in [CLAIMS.md](CLAIMS.md), and for one at `role.…` or `skills.…`, follow [LINES.md](LINES.md). For a judge flag, propose a fix, or tell the user they can accept it when approving in `cv-export`.
9. **Offer a critique.** After a review with no code finding, ask: "Do you want to run a critique?" Yes: `cv-critique`.
10. **Hand over.** Done when the user says the draft is good, the latest review has no code finding, and its revision is the draft's: hand over to `cv-export`, where the user approves.

## Guardrails

- The draft changes only through `draft save` (and `claim add` / `claim remove`). A hook blocks Edit and Write in the data folder's `cvs/`; write nothing there from Bash.
- Pass `--confirmed-by-user` only to `claim add`, and only after the user's yes in chat for that fact.
- Every fact in a line comes from what it cites.
