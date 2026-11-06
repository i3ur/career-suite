# Agent notes

- No personal data in this repo. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`; real data is read from the data folder (`CAREER_DATA` or `.career-data`) at run time only.
- Run `npm run check` after code changes. No CI by design.
- TypeScript runs directly (tsx / vitest); imports use `.ts` extensions; no build step.
- The bank reader must keep matching Career Tracker's Python parser: after changing `packages/core/src/bank`, run `npm run bank:compare` against the real bank.
- Do not commit or push without the user's go-ahead.
