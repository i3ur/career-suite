---
name: bank-claim
description: Add or correct confirmed career evidence from the user's account. Use after job-fit when the user says a gap or partial line is wrong, has a story for it, or asks to add a fact to the bank.
---

# Bank claim

For an explicitly selected v3 bank, follow [v3 collection](../bank-claim/v3.md) and stop there. For an existing directory, check the format with `npm run --silent bank -- stats --bank DIR --json`. A failed read requires investigation. Never initialise over an unreadable bank.

## Bank v2

Turn the user's story behind a gap into one new Claim (one fact) and one confirmed note (the user's words). Code picks the ids and writes the files; you ask the facts and draft the statement. A Claim is evidence: write only what the user tells you, never a guess.

Run commands from career-suite: `npm run --silent jobs|bank -- <command>`; with no command, each prints its usage. Below, `<data folder>` means the path `npm run --silent data-root` prints.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Steps

One gap at a time, all steps for one gap before the next.

1. **Pick the gap.** Take the line the user names. If they name none, run `jobs gaps <JOB-id> --json` (or use the fit from `job-fit`), list the must-have gaps and partials in one line each, and ask which one has a story. Done when you have one requirement line (its id, text and the check's reasoning).
2. **Look in the bank first.** Search `<data folder>/bank/claims` and `bank/notes` for the topic (grep the key words). If a Claim already says it, show it (`bank show <id>`) and say: "The bank has this. The check may have missed it." Then write nothing: offer a new check (`job-fit`) or a fix of the requirement line (`job-reqs`). If a Claim says part of it, say so and ask only for the missing facts.
3. **Ask the facts.** One or two short questions at a time, five questions at most per gap. Skip what the user already said.
   - What did you do? Was it your own work, or the team's?
   - Where: at which job, or a personal project?
   - When: which year, and for how long?
   - How big: users, team, size, time. Only numbers the user knows; never ask them to guess one.
   - What changed: the result. Did it reach production, or stay an experiment?
4. **Decide: real evidence or not.** Say "This is not real evidence. Leave the gap." and write nothing when:
   - the user only read about it, took a course, or plans to learn it;
   - someone else did the work, and the user only watched or used it;
   - the user cannot tell one concrete fact: what, where, when.
   When the story is a near skill and not the asked one (one message queue for another, a small script for "Python development"), say it is partial at best. You may still record it, but the statement says what the user did, not the requirement.
   Be kind and short. A gap is fine: it is already in the learning list (`gaps/` in the data folder).
5. **Draft the Claim.** One fact per Claim. A story with two or three separate facts gives two or three Claims; they share one note (write the first with `bank new claim`, then cite its note in the others' `evidence`).
   - `statement`: plain words, only the user's facts. Keep every qualifier (experiment, prototype, partial, approximately, personal). No new tool, title or scope word (end-to-end, flagship, led). Copy numbers as the user said them; no rounding. Never take words from the job posting unless the user did that very thing.
   - `type`: `experience` (something done at a job or project), `skill` (a skill across jobs), `profile` or `application`.
   - `links`: the Role (`ROLE-…`; list them in `<data folder>/bank/roles`), and Projects or Claims the story belongs to. A personal project has no Role: give `prefix` (for example `PERSONAL`).
   - `visibility`: `public_cv` unless the user says otherwise. Say it in one line.
   - `role_tags`: at least one core tag (`staff_tl`, `solution_architecture`, `unity_game`, `ai_dx`, `em_track`); copy the tags of similar Claims of the same Role.
   - `level`: skill Claims only, and only from facts: learning (tried it), working (used it in real work), strong (used it a lot, others relied on it), expert (others learned from the user). Never higher than the facts.
   - `topic`: a short id part in capitals, like `CHAT-BOT`.
   - The note: `title` (one line), `source: gap` (or `conversation` when it is not from a gap), and `body`: the date, the job and requirement line, then the user's words, quoted as they said them, questions and answers. Never polish the user's words in the note.
6. **Show, then ask.** Show the statement, type, links, visibility, role_tags, level (if any) and the note body. Ask: "Do I add this to the bank?"
7. **Look for a match.** On a yes, before you write anything, compare the draft with the bank's Claims of the same Role or project (grep `<data folder>/bank/claims` for the Role id and the key words; `bank show <id>`). X is a match when it tells of the same work and the draft is:
   - **extendable**: X plus more (a number, scope, result or tool X lacks). Suggest: extend X, its statement gets the new facts.
   - **similar**: the same fact in other words, or each tells part of it. Suggest: rephrase X's statement to cover both.
   Show X's id and statement, what the draft adds, the suggested action and X's new statement, then ask: "Merge into X like this?" The user may approve, change it, or choose to add a new Claim instead.
   Done: no match, the user's yes to a merge, or the user's choice of a new Claim.
8. **Write.**
   - **A new Claim:** write the input JSON in your scratchpad (below), run `bank new claim --from <file> --dry-run`, check the ids and text, then run it without `--dry-run`. If the command lists problems, fix the input and run again; it writes nothing while there is a problem.
   - **A merge:** write the note as `<data folder>/bank/notes/UCN-<today>-<topic>.md` (`kind: note`, `date`, `title`, `source`, and the body as in step 5), put X's new statement in X's file, and add the note id to X's `evidence`. Run `npm run bank -- fmt`.
   Then run `bank check` and show the result.
9. **Hand off.**
   - `bank-wording` for the new Claim, or for X: its statement changed, so its wordings need the user's approval again. A `public_cv` or `application_only` Claim has no wording yet, so a CV cannot use it until then.
   - Then check the fit again: `job-fit` (it runs `jobs check`). Show the line you worked on, before and after.
   - **Update the CV.** If this job has a draft (`npm run --silent cv -- draft show <JOB-id> --json` is not `404`), say what happened (added as new <CLM-id>; merged into X; X rephrased) and ask: "Update the CV for this job?" Yes: `cv-edit`, for this job's CV only. A merge changes the lines that cite X; a new Claim the fit does not pick needs `claim add` there. Other CVs that cite X stay as they are.
   - Then the next gap, or the CV (`cv-draft`) when the job has no draft.

## Input file for `bank new claim`

```json
{
  "topic": "CHAT-BOT",
  "claim": {
    "type": "experience",
    "statement": "At Acme, built an experimental chat bot with a workflow tool to check order status; it stayed an experiment.",
    "visibility": "public_cv",
    "role_tags": ["staff_tl", "ai_dx"],
    "links": ["ROLE-ACME-2020"]
  },
  "note": {
    "title": "Acme chat bot experiment",
    "source": "gap",
    "body": "User said on 2026-03-01, about requirement R3 of JOB-…: \"…\""
  }
}
```

The command picks the ids (`CLM-<Role employer, SKILL, PROFILE, APP or prefix>-<topic>-01`, next free number; note `UCN-<today>-<topic>`), puts the note in `evidence`, sets `checked` to today, and writes both files in canonical form. Optional Claim fields: `level`, `as_of`, `review_after`, `sources`, more `evidence` (existing note ids). It refuses `wording` and `approved`: wordings go through `bank-wording`, and approval is the user's only.

## Rules

- Never write a Claim from a guess, from the job posting, or from what "people in that role usually do". Only from facts the user told you in this conversation.
- Change an existing Claim only through a merge the user approved (step 7): its statement and `evidence`, nothing else.
- Never write `wording` or `approved` here. Never close a gap file (`status: closed` is the user's choice).
- Do not commit in the data folder unless the user asks.
