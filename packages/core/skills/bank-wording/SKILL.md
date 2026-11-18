---
name: bank-wording
description: Write and approve Claim wordings in the Evidence Bank. Use when the career-data pre-commit hook blocks on wording-missing or wording-changed, when bank check reports those codes, or when the user asks to add, change or approve a Claim's wording.
---

# Bank wording

Turn a Claim's `statement` into `wording` lines the user approves, then stamp the Claim with `bank approve`. The pre-commit hook in career-data blocks a commit while a printed Claim has no wording (`wording-missing`) or its statement or wordings changed since the last approval (`wording-changed`). Code never judges the words: the user's approval is the check.

The user is not a native English speaker. Explain every choice of word in plain, short sentences. Never ask them which English verb fits: ask about facts, and choose the verb yourself.

Run the commands from career-suite. They find the data folder (career-data) themselves. To get its path, run `npm run --silent data-root`; below, `<data folder>` means that path. Read and edit the bank files in `<data folder>/bank`.

```
npm run --silent bank -- check --strict --json
npm run --silent bank -- approve <CLM-ID>...
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes.

## Steps

Go one Claim at a time, all steps for one Claim before the next.

1. **List the Claims.** Take the ids from the hook's message, from the user, or from `bank check --strict --json` (issues with code `wording-missing` or `wording-changed`). Done when you have the list and have told the user how many Claims there are.
2. **Show the Claim.** Print the `statement`, the notes it cites under `evidence` (their body, briefly), and the current wordings. For `wording-changed`, show what changed since the last approval with `git -C <data folder> diff` / `git -C <data folder> log -p` on the Claim's file.
3. **Pick the verb** (see *Picking the verb*). If the statement and its notes already settle it, skip the questions. Otherwise ask one or two yes/no questions, never more than three per Claim.
4. **Record the answers.** When the user's answers add a fact the statement lacks ("did the upgrades himself; nobody else was responsible"), add it to the `statement` in plain words, and write a confirmed note `<data folder>/bank/notes/UCN-<today>-<claim-slug>-wording.md` (`kind: note`, `date`, `title`, `source: conversation`, the user's answers in the body) and add its id to the Claim's `evidence`. Then later wordings of this Claim need no questions. Show the user the new statement.
5. **Propose wordings.** One to three lines, each with a one-line reason for its verb, for example: *"Owned": you decided when to upgrade, did the upgrades yourself, and nobody else was responsible.* Follow the Wording rules below.
6. **Get approval for each wording.** The user approves, edits or rejects each line separately. Write only approved lines (and the user's own edits) into `wording`. If they reject all, go back to step 3 or skip the Claim and say it still blocks the commit.
7. **Stamp.** When every wording on the Claim is approved and the file is saved, run `bank approve <id>`. Never write the `approved` field by hand: it is a hash only the command computes. Done when the command prints `approved <id>` (or `already current`).

After the last Claim, run `bank check --strict` and show the result. Do not commit unless the user asks.

## Picking the verb

The verb says how much of the work was the user's. Choose it from facts, by asking these questions in this order and stopping at the first yes that the statement or notes don't already answer:

| Question about what you did | If yes |
| --- | --- |
| Did other people do the work while you told them what to do? | led |
| Was it your decision, and your problem if it went wrong, over a long time? | owned |
| Did you start it or push it through, maybe across teams, without being asked? | drove, introduced |
| Did you have formal authority over people, budget or schedule? | managed |
| Did you do the hands-on work yourself? | built, implemented, wrote |
| Were you one of several people working on it? | contributed to, worked on |

Ask in simple words, one question per line, so the user can answer "yes" or "no". Example: "Did you decide when the upgrade happened, or did someone else decide?"

Use this ladder only for yourself, never show it: *helped / contributed / used* < *built / implemented / delivered / introduced* < *led / owned / drove / managed*. A draft verb higher on the ladder than any verb or fact in the statement is your cue to ask a question before you use it. A lower verb is always safe.

## Wording rules

Follow `<data folder>/cv-letters/generation-policy.md` (section Wording). In short:

- A wording prints as is on a CV or in a letter: short, no full stop at the end.
- It says nothing the statement doesn't: no new tool, employer, title or scope word (flagship, end-to-end, daily).
- Keep every qualifier the statement has (approximately, prototype, partial, helping, personal). Rewording a qualifier is fine ("approximately" to "about").
- Copy numbers exactly as the statement has them. Do not check, round, convert or comment on numbers: the user checks numbers.
