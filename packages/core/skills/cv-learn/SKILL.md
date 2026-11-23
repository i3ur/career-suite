---
name: cv-learn
description: Show the wordings the user improved by hand on sent CVs, proposed as those Claims' new first wording in the Evidence Bank, and accept or decline each one on the user's yes. Use when the user asks what sent CVs teach, asks for learn proposals, or after mark-sent when there are open proposals.
---

# Learn from sent CVs

When two or more sent CVs reword the same Claim the same way by hand, code proposes that wording as the Claim's new first wording. Later CVs then start from it. The user decides on each proposal: accept, decline, or later. The bank changes only when the user accepts.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run all commands from career-suite:

```
npm run --silent cv -- learn --json
npm run --silent bank -- show <CLM-id>
npm run --silent cv -- learn accept <L-id> --confirmed-by-user --json
npm run --silent cv -- learn decline <L-id> --confirmed-by-user --json
npm run --silent bank -- check
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes. The step skills do this check too; once it is `ok` here, they can skip it.

## A proposal

`cv learn --json` gives `proposals`, each with:

- `id`: `L-` and 6 hex characters. It is Career Tracker's id, so a decline made there still counts.
- `claim`: the Claim id. `current`: its first wording now. `value`: the proposed first wording.
- `sources`: the sent CVs that use `value` (`applications/<folder>` from Career Tracker, or a sent CV's id from the CV app).
- `group`: Career Tracker's archetype, or `cv-app` for CVs sent from career-suite.
- `option: true`: sent CVs reworded this Claim in several ways, each once. Each way is its own proposal; the user picks at most one.
- `alsoUsedBy`: other groups whose sent CVs print this Claim. Accepting changes their next CVs too.

## Steps

1. **List.** Run `cv learn --json`. No proposals: say so and stop.
2. **Show each proposal.** Group them by `claim`. There can be many (40 or more): say how many proposals and Claims there are, then show about 5 Claims at a time and ask about those before the next ones. The user may also name a Claim to start with, or stop at any time. Two proposals of one Claim with the same `value` (from different groups) are one choice: show them once, and run accept on one of them; the other then drops out, because the bank has that wording first. For each Claim, run `bank show <CLM-id>` and show its `statement` in one line. Then for each proposal:
   - `current` → `value`, with the words that differ easy to see.
   - From: the `sources`, in short.
   - If `option` is true: "One of N ways your CVs used; pick one."
   - If `alsoUsedBy` is not empty: "This also changes the next CVs for: …".
   - Check that `value` says no more than the Claim's `statement`. If it adds a fact (a number, a tool, a stronger verb, a scope word), say so: accepting it puts that fact in every later CV.
3. **Ask per proposal.** "Accept, decline, or later?" The user may answer for several at once ("accept the first, decline the rest").
   - Accept: `value` becomes the Claim's first wording.
   - Decline: never proposed again.
   - Later: nothing is written; it is proposed again next time.
4. **Do what the user said.** Only after the user's yes in chat for that proposal id:
   - Accept: `cv learn accept <L-id> --confirmed-by-user --json`. It writes the bank: `value` first in the Claim's wordings, a new note `UCN-<date>-learn-…` in its evidence, `checked` today. The approval stamp is renewed only if the Claim's wordings were approved before.
   - Decline: `cv learn decline <L-id> --confirmed-by-user --json`. It writes `applications/learn-decisions.toml`.
   - Never pass `--confirmed-by-user` without that yes.
   - Each command prints `done` and the proposals left. Ids of the others stay the same. It fails with `status: 404` ("No open proposal"): run `cv learn --json` again; it was decided already.
5. **Options.** After the user accepts one option of a Claim, the other options of that Claim are still open. Ask: decline them, or leave them for later?
6. **Check the bank.** After any accept, run `bank check`. Show any finding.
   - `done` says "Its wordings weren't approved before": the Claim needs the user's approval of its wordings. Hand over to `bank-wording`.
7. **End.** Say what was accepted, declined and left. The bank in career-data has changed; do not commit it unless the user asks.

## Rules

- The bank changes only on the user's yes, through `learn accept`. Never edit bank files by hand to accept a proposal, and never write an `approved` field.
- Never decline for the user either: a decline is kept for good.
- Never change a proposal's `value`. If the user wants other words, that is a wording change: hand over to `bank-wording`.
- Do not commit in the data folder unless the user asks.
