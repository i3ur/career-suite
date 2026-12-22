# Gap Checker service

- The Gap Checker page and its eval live in `apps/gap-checker`. Its `src/gap-service.ts` keeps a copy of this service's response types: change both together.
- After changing the prompt (`packages/core/skills/job-fit/rules.md`) or the bank rendering, run the eval: `npm run gap-checker:eval`.
- V3 checks read every current fact and ask for no permission ([ADR 0002](../../docs/adr/0002-bank-stores-facts-not-use.md)). `evaluationBank` in `src/bank.ts` keeps Sources, record IDs and the person's identity out of model calls.
