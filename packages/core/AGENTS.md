# @career/core

- Keep it free of React and browser code, so command-line tools and services can import it.
- `src/bank-v2/schemas.ts` (Zod) is the Bank v2 contract. After changing a schema, update the field order in `src/bank-v2/kinds.ts` and run `npm run schemas`; `schemas/*.json` are generated.
- Bank v2 files are written through `serializeEntity`/`writeEntity` (or fixed with `npm run bank -- fmt`), so they stay canonical. After changing a bank, run `npm run bank -- check [--bank DIR]`.
- `npm run bank -- new claim --from <file.json>` (`src/bank-v2/new.ts`) picks the Claim and note ids, cites the note and writes both, or nothing on any problem. It refuses `wording` and `approved` on purpose: wordings go through the `bank-wording` skill, approval is the user's.
