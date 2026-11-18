# Agent notes

- Layout: `home/` (home screen and API, run by `npm start`), `apps/cv-letters`, `apps/evidence-bank`, `packages/core` (`@career/core`), `packages/ui` (`@career/ui`), `services/gap-checker`, `tools/cv-render` (Python). README describes each product and its commands.
- No personal data in this repo. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`; real data is read from the data folder (`CAREER_DATA` or `.career-data`) at run time only.
- Run `npm run check` after code changes (typecheck, tests, and cv-render's Python tests, which need `uv`). No CI by design.
- TypeScript runs directly (tsx / vitest); imports use `.ts` extensions; no build step.
- The bank reader must keep matching Career Tracker's Python parser: after changing `packages/core/src/bank`, run `npm run bank:compare` against the real bank.
- Do not commit or push without the user's go-ahead.
- Bank v2 files are written only through `serializeEntity`/`writeEntity` (or fixed with `npm run bank -- fmt`), so they stay in canonical form. Run `npm run bank -- check [--bank DIR]` on a v2 bank after changing it (the default is `bank/` in the data folder).
- The Zod schemas in `src/bank-v2/schemas.ts` are the Bank v2 contract. After changing one, update the field order in `src/bank-v2/kinds.ts` and run `npm run schemas`; never edit `packages/core/schemas/*.json` by hand.
- UI: React, served by Vite through `npm start` (no build step). Shared components and styles live in `packages/ui` (`@career/ui`); use its components and `--ck-*` colour tokens rather than new ones, and move a component there once a second app needs it. UI tests render to static markup (`react-dom/server`), no browser needed.
- `packages/core` stays free of React and browser code, so command-line tools and services can use it.
- `services/gap-checker` is used over HTTP by `~/work/gap-checker` (its page and eval), which keeps a copy of the response types in `src/lib/gap-service.ts`: change both together, and run Gap Checker's eval (`pnpm eval`) after changing the prompt or the bank rendering.
- Agent skills live in `packages/core/skills/<name>/SKILL.md`, in plain Markdown that any agent can read; edit them there. `.claude/skills` is a symlink to that folder so Claude Code loads them; other agents can link or read the same folder. Skills run from career-suite and reach the data folder through `CAREER_DATA` / `.career-data`; `npm run --silent data-root` prints its path.
- `tools/cv-render` renders the CV app's DOCX and PDF. It started as Career Tracker's renderer (Career Tracker's `tools/cvkit`), but no longer has to match Career Tracker's output. After changing it, export a real draft and look at the result.
- CV and letter gates: approve needs a review of the current revision with no code finding (judge flags only when accepted); export needs an approved revision. Keep these gates when changing `apps/cv-letters`.
- Learn: proposal ids must stay Career Tracker's (`L-` + sha1 of `group|wording|claim|norm(value)`), so its declines in `applications/learn-decisions.toml` still apply. Accepting writes the bank only on the user's click.
- Critique: `apps/cv-letters/src/critique.ts` holds the rules (`RULES`), part weights and the judge prompt; the "CV critique rules" doc describes them for the user. Change both together, bump `CRITIQUE_VERSION`, and run `npm run cv:critique-eval` against the user's ratings. It runs on demand only: never wire it into review, approve or export.
- Review judge: after changing `apps/cv-letters/src/judge.ts` or the code check, run `npm run cv:review-eval`.
