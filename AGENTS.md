# Agent notes

- No personal data in this repo. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`; real data is read from the data folder (`CAREER_DATA` or `.career-data`) at run time only.
- Run `npm run check` after code changes. No CI by design.
- TypeScript runs directly (tsx / vitest); imports use `.ts` extensions; no build step.
- The bank reader must keep matching Career Tracker's Python parser: after changing `packages/core/src/bank`, run `npm run bank:compare` against the real bank.
- Do not commit or push without the user's go-ahead.
- Bank v2 files are written only through `serializeEntity`/`writeEntity` (or fixed with `bank fmt`), so they stay in canonical form. Run `npm run bank -- check` on a v2 bank after changing it.
- The Zod schemas in `src/bank-v2/schemas.ts` are the Bank v2 contract. After changing one, update the field order in `src/bank-v2/kinds.ts` and run `npm run schemas`; never edit `packages/core/schemas/*.json` by hand.
