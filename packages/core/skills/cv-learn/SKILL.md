---
name: cv-learn
description: Show the texts the user improved by hand on sent CVs, proposed as approved Wordings for later CVs, and accept or decline each one on the user's yes. Use when the user asks what sent CVs teach, asks for learn proposals, or after mark-sent when there are open proposals.
---

# Learn from sent CVs

When two or more sent CVs reword the same facts the same way, code proposes that text as an approved Wording. Later CVs can then use it. The user decides on each proposal: accept, decline, or later. The bank never changes here.

Run commands from career-suite: `npm run --silent cv|bank -- <command>`; with no command, each prints its usage.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

## A proposal

`cv learn --json` gives `proposals`, each with:

- `id`: `L-` and 6 hex characters.
- `claim`: the citations the text rests on, separated by spaces.
- `current`: an approved text for the same facts now, or empty. `value`: the proposed text.
- `sources`: the jobs whose sent CVs use `value`.

## Steps

1. **List.** Run `cv learn --json`. No proposals: say so and stop.
2. **Show each proposal**, about 5 at a time; say first how many there are. For each:
   - `current` → `value`, with the words that differ easy to see, and the `sources` in short.
   - What the cited facts say (`bank show <ID>`), in one line.
   - Whether `value` says more than those facts (a number, a tool, a stronger verb, a scope word). If so, say it: accepting puts it on later CVs.
3. **Ask per proposal.** "Accept, decline, or later?" The user may answer for several at once ("accept the first, decline the rest"). Later: nothing is written, and it is proposed again next time.
4. **Do what the user said.** Only after the user's yes in chat for that proposal id:
   - `cv learn accept <L-id> --confirmed-by-user --json` approves that exact text with those citations.
   - `cv learn decline <L-id> --confirmed-by-user --json` never proposes it again.
   - Each prints `done` and the proposals left. `status: 409`: the proposal or its facts changed, or it was decided already; run `cv learn --json` again.
5. **End.** Say what was accepted, declined and left.

## Rules

- Never decide for the user: a decline is kept for good too.
- Never change a proposal's `value`. If the user wants other words, hand over to `bank-wording`. If they report a new or wrong fact, `bank-claim`.
- Do not commit in the data folder unless the user asks.
