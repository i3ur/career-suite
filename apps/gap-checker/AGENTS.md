<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Gap Checker page

- Next.js page plus the eval. The logic (bank, report, citation check, posting fetch) lives in `services/gap-checker`; `src/lib/gap-service.ts` is its HTTP client and mirrors its response types: keep them in step.
- This app has its own `tsconfig.json` (Next's bundler resolution, `@/` paths), so the root typecheck skips it. Run `npm run gap-checker:check` (Next typegen + typecheck) after changes here; `npm run check` runs it too. Tests in `test/` run with the root `npm test`.
- The eval's postings, labels and runs are personal: they live in `eval/local/` (gitignored). Never copy postings or bank data into the repo.
