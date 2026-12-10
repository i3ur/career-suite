# Agent notes

- README describes each product, its folder and its commands. TypeScript runs directly (tsx, vitest): imports use `.ts` extensions and there is no build step.
- Run `npm run check` after code changes (typecheck, tests, and the Python tests of cv-render and Applications, which need `uv`). There is no CI.
- Commit and push only on the user's go-ahead.
- The repo is public. The `pre-commit` and `commit-msg` hooks (`.githooks/`, on after `npm install`) run `npm run guard`: they refuse personal terms from the data folder (bank identity, contacts, employers, `<data>/public-guard.txt`), secrets, private paths, real emails, documents outside test fixtures, and a commit identity that isn't a no-reply address. Fix the finding; don't skip the hook.
- The user is not a native English speaker: write to them in plain, short sentences, and ask about facts, not English wording.
- Approvals belong to the user: wordings, CVs and what was sent. Pass `--confirmed-by-user` (`approve`, `sent`, `claim add`, `learn accept|decline`) only after the user says yes in chat to that revision, Claim or proposal. The `approved` field is written by code only.
- Personal data lives in the data folder (`CAREER_DATA` or `.career-data`; `npm run --silent data-root` prints it), read at run time only. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`.
- Change the data folder through the CLIs: `npm run bank` for the bank, `npm run cv -- draft save` for CVs. A hook blocks Edit/Write on those files; Bash writes get past it, so write them with the CLI only.
- Skills live in `packages/core/skills/<name>/` (`.claude/skills` links there); edit them there. A skill's `rules.md` is also a model prompt read by code: changing it fails a hash test, whose comment says what to check before you put in the new hash.
- UI: React served by Vite (`npm start`). Use `@career/ui` components and `--ck-*` colour tokens; move a component into `@career/ui` once a second app needs it. UI tests render static markup with `react-dom/server`.
- `packages/core`, `apps/applications`, `apps/cv-letters`, `apps/self-education`, `services/gap-checker` and `tools/cv-render` have their own `AGENTS.md`: read it before changing code there.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`i3ur/career-suite`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
