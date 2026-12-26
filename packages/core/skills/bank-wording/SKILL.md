---
name: bank-wording
description: Write and approve the texts (Wordings) a CV may print for facts in the Evidence Bank. Use when new or changed facts have no approved Wording, when a changed fact ended an approval, or when the user asks to add, change or approve a Wording.
---

# CV Wordings

A Wording is one line a CV may print, with every fact it rests on. Wordings belong to the CV app, not to the bank: writing one never changes a fact. The user approves the exact text and its facts together.

Explain each choice of word to the user. Ask them about facts, and choose the English verb yourself.

Run commands from career-suite: `npm run --silent cv|bank -- <command> --json`. First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## Steps

1. **List the facts.** Take the records the user names, or the ones just added with `bank-claim` or `bank-intake`. `cv wordings` lists the saved texts. A text whose facts changed no longer counts as approved: `cv draft show` leaves it out of `availableWordings`.
   Done: you have the list, and the user knows how many there are.
2. **Read the fact.** `bank show <ID>`: its text, `attribution`, and the Sources behind it.
3. **Pick the verb** (below). Ask one or two yes/no questions only when the fact does not settle it. An answer that adds a fact goes into the bank first (`bank-claim`).
4. **Write the proposal** in your scratch folder: `{"wordings": [{"id": "WORDING-…", "text": "…", "section": "experience", "role": "ROLE-…", "citations": [{"id": "CONTRIBUTION-…"}]}]}`.
   - `section`: `experience`, `skills`, `projects` (with `project`) or `summary`.
   - `citations`: every fact the text uses. A field takes a `path`: `{"id": "ROLE-…", "path": "title"}`.
   - Keep the `id` when you change a text. A years-of-experience line needs an `experience` rule: see [Experience in a Summary](../../../../apps/cv/README.md#experience-in-a-summary).
5. **Preview and ask.** `cv wording preview --file FILE` prints the exact texts, their facts and a `token`. Show each text beside its facts, with a one-line reason for its verb. The user approves, edits or rejects each one. After an edit or a rejection, change the file and preview again.
6. **Approve.** Only after the user's yes to that exact preview: `cv wording approve --file FILE --token TOKEN --confirmed-by-user`.
   Done: the output lists each approved text.
7. **Where it fits.** When the user says a text suits only job CVs, or no CV: `cv wording use <WORDING-id> job|none --confirmed-by-user`.

## Picking the verb

The verb says how much of the work was the user's. Go down this list and stop at the first yes the fact already gives or the user tells you:

| Question about what you did | If yes |
| --- | --- |
| Did other people do the work while you told them what to do? | led |
| Was it your decision, and your problem if it went wrong, over a long time? | owned |
| Did you start it or push it through, maybe across teams, without being asked? | drove, introduced |
| Did you have formal authority over people, budget or schedule? | managed |
| Did you do the hands-on work yourself? | built, implemented, wrote |
| Were you one of several people working on it? | contributed to, worked on |

Ask in simple words the user can answer with "yes" or "no". A lower verb is always safe. A customer's or a team's work is never the user's: "Recommended …", not "Implemented …".

## Text rules

- It prints as it is on a CV: short, one line.
- It says nothing its facts don't: no new tool, employer, title or scope word (flagship, end-to-end, daily), and no cause the facts leave open.
- Keep every limit the fact has (about, prototype, partial, helped, personal). Rewording a limit is fine ("approximately" to "about").
- Copy numbers exactly. Do not round, convert or comment on them: the user checks numbers.

## Rules

- Approval is the user's. Pass `--confirmed-by-user` only after their yes to that preview.
- Never edit files in the data folder's `cvs/` by hand.
- Do not commit in the data folder unless the user asks.
