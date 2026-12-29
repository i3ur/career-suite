# CV

- `npm run cv` (`src/cli.ts`) is the app for agents: one command per `api.ts` route, calling the same function. Add a command with every new route; `test/cli-parity.test.ts` checks it.
- Gates: approve needs a review of the current revision with no code finding (judge flags only when accepted); export needs an approved revision. Keep both.
- Citations: a CV line cites its fit's (or setup's) evidence plus what the user added to that draft (`added`, via `claim add` or the page); the fit file stays as the fit check wrote it. A job CV the agent picked (`selection: agent`, from `draft new --skeleton`) may cite every fact. `plan` in `src/v3/draft.ts` is the one place that decides this (`allowed`, and `summary` for Summary lines). Evidence that a new fit drops is flagged by the review's code check until it is added or its line deleted.
- The bank asks for no permissions ([ADR 0002](../../docs/adr/0002-bank-stores-facts-not-use.md)). `fits` in `src/v3/material.ts` decides which CVs a Wording suits. `personal` and `identifies` in `packages/core/src/bank-v3/use.ts` keep the person's identity out of model calls.
- The Summary (`src/v3/models.ts`) is written by a model call from the bank's facts; draft code leaves bullets out of it.
- After changing the judge in `src/v3/models.ts`, its prompt or the code check, run `npm run cv:review-eval`. It uses a synthetic bank.
- History: an approved Revision and its export must open from their saved evidence and digests, whatever the bank says now. CVs sent before the current bank format live in `cvs/versions/` and are read-only (`--legacy`).
- Critique (`src/critique.ts`) holds `RULES`, part weights and the judge prompt; the user's "CV critique rules" doc describes them. Change both together, bump `CRITIQUE_VERSION`, and run `npm run cv:critique-eval`, a smoke check on made-up data. Critique runs on demand only, apart from review, approve and export.
- Learn (`src/v3/learn.ts`): keep the proposal id format (`learnProposalId` in core), so earlier declines still apply. Accepting approves a Wording; it never changes the bank.
