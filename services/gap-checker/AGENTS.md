# Gap Checker service

- The Gap Checker page and its eval live in `apps/gap-checker`. Its `src/gap-service.ts` keeps a copy of this service's response types: change both together.
- After changing the prompt (`packages/core/skills/job-fit/rules.md`) or the bank rendering, run the eval: `npm run gap-checker:eval`.
