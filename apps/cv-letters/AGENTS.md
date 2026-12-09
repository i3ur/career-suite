# CV and Letters

- `npm run cv` (`src/cli.ts`) is the app for agents: one command per `api.ts` route, calling the same function. Add a command with every new route; `test/cli-parity.test.ts` checks it.
- Gates: approve needs a review of the current revision with no code finding (judge flags only when accepted); export needs an approved revision. Keep both.
- Citations: a CV line cites its fit's (or setup's) Claims plus the Claims the user added to that draft (`added` in its front matter, via `claim add` or the page); the fit file stays as the fit check wrote it. A Summary line may also cite any approved, CV-eligible Claim (`summaryCitable`). A cited Claim that a new fit drops is kept with a `not-in-fit` warning, and the review's code check flags it until it is added or its line deleted. A job CV the agent picked (`selection: agent`, from `draft new --skeleton`) may cite any CV-eligible Claim instead (`agentAllowed`); keep `sourceClaims` the one place that decides this.
- The Summary (`src/summary.ts`) is written by a model call from Claims; draft code leaves bullets out of it.
- A letter's motivation is the user's words: prompts and skills add no reasons to it.
- After changing `src/judge.ts` or the code check, run `npm run cv:review-eval`.
- Critique (`src/critique.ts`) holds `RULES`, part weights and the judge prompt; the user's "CV critique rules" doc describes them. Change both together, bump `CRITIQUE_VERSION`, and run `npm run cv:critique-eval` against the user's ratings. Critique runs on demand only, apart from review, approve and export.
- Learn: keep the proposal id format (`L-` + sha1 of `group|wording|claim|norm(value)`), so earlier declines in `applications/learn-decisions.toml` still apply. Accepting writes the bank only on the user's click.
