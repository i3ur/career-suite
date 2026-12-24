# Agent notes

- README describes each product, its folder and its commands. TypeScript runs directly (tsx, vitest): imports use `.ts` extensions and there is no build step.
- Before changing code in a folder, read the nearest `AGENTS.md` on its path; most apps, services and packages have one.
- Run `npm run check` after code changes; it also runs the Python tests of cv-render, which need `uv`. There is no CI.
- The repo is public. Commit and push only on the user's go-ahead. The git hooks (`.githooks/`, on after `npm install`) run `npm run guard`, which refuses personal data, secrets and a commit identity that isn't a no-reply address. Fix what it finds and commit again, with the hook on.
- The user is not a native English speaker: write to them in plain, short sentences, and ask about facts, not English wording.
- Approvals belong to the user: bank records, wordings, CVs and what was sent. Pass `--confirmed-by-user` (`bank apply`, `wording approve`, `setup apply`, `approve`, `sent`, `claim add`, `learn accept|decline`) only after the user says yes in chat to that exact preview, revision, fact or proposal. Confirmation stamps are written by code only.
- Personal data lives in the data folder (`CAREER_DATA` or `.career-data`; `npm run --silent data-root` prints it), read at run time only. Write it only through the CLIs: `npm run bank` for the bank, `npm run cv -- draft save` for CVs. A hook blocks Edit/Write in its `cvs/`, but not in `bank/` and not from Bash, so the CLI is the guard. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`.
- Skills live in `packages/core/skills/<name>/` (`.claude/skills` links there); edit them there. A skill's `rules.md` is also a model prompt read by code: changing it fails a hash test, whose comment says what to check before you put in the new hash.
- UI: React served by Vite (`npm start`). Use `@career/ui` components and `--ck-*` colour tokens; move a component into `@career/ui` once a second app needs it. UI tests render static markup with `react-dom/server`.

## Agent skills

### Issue tracker

Issues live in Linear (team Career Suite, key `CS`), not in GitHub Issues. Before you create, read or close one, read `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. Before you explore an area or name a domain concept, read `docs/agents/domain.md`.
