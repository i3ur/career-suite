# Gap Checker service

- `~/work/gap-checker` (its page and eval) calls this service over HTTP and keeps a copy of the response types in its `src/lib/gap-service.ts`: change both together.
- After changing the prompt (`packages/core/skills/job-fit/rules.md`) or the bank rendering, run Gap Checker's eval (`pnpm eval` in `~/work/gap-checker`).
