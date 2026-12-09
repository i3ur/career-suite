# Agent notes

- Job applications (from an opening to what was sent) go through the `apply` skill; it names the step skills in order. CV steps 6–8 are `cv-draft`, `cv-edit` and `cv-export`; step 9 is `letter`, step 11 `mark-sent`, and `cv-learn` comes later.
- The gap/fit prompt is `packages/core/skills/job-fit/rules.md`, read by `services/gap-checker/src/report.ts`; `services/gap-checker/test/rules.test.ts` holds its hash, so a change there needs a new hash.
- Approvals are the user's only: wordings, CVs, letters and what was sent. Never write an `approved` field by hand, and never approve for the user.
- Layout: `home/` (home screen and API, run by `npm start`), `apps/cv-letters`, `apps/evidence-bank`, `packages/core` (`@career/core`), `packages/ui` (`@career/ui`), `services/gap-checker`, `tools/cv-render` (Python). README describes each product and its commands.
- No personal data in this repo. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`; real data is read from the data folder (`CAREER_DATA` or `.career-data`) at run time only.
- Run `npm run check` after code changes (typecheck, tests, and cv-render's Python tests, which need `uv`). No CI by design.
- TypeScript runs directly (tsx / vitest); imports use `.ts` extensions; no build step.
- Do not commit or push without the user's go-ahead.
- Bank v2 files are written only through `serializeEntity`/`writeEntity` (or fixed with `npm run bank -- fmt`), so they stay in canonical form. Run `npm run bank -- check [--bank DIR]` on a v2 bank after changing it (the default is `bank/` in the data folder).
- New Claims (the `bank-claim` skill) go through `npm run bank -- new claim --from <file.json>` (`src/bank-v2/new.ts`): code picks the Claim and note ids, cites the note, and writes both through `writeEntity`, or nothing on any problem. It refuses `wording` and `approved`: wordings go through `bank-wording`, approval is the user's.
- The Zod schemas in `src/bank-v2/schemas.ts` are the Bank v2 contract. After changing one, update the field order in `src/bank-v2/kinds.ts` and run `npm run schemas`; never edit `packages/core/schemas/*.json` by hand.
- UI: React, served by Vite through `npm start` (no build step). Shared components and styles live in `packages/ui` (`@career/ui`); use its components and `--ck-*` colour tokens rather than new ones, and move a component there once a second app needs it. UI tests render to static markup (`react-dom/server`), no browser needed.
- `packages/core` stays free of React and browser code, so command-line tools and services can use it.
- `services/gap-checker` is used over HTTP by `~/work/gap-checker` (its page and eval), which keeps a copy of the response types in `src/lib/gap-service.ts`: change both together, and run Gap Checker's eval (`pnpm eval`) after changing the prompt or the bank rendering.
- Agent skills live in `packages/core/skills/<name>/SKILL.md`, in plain Markdown that any agent can read; edit them there. `.claude/skills` is a symlink to that folder so Claude Code loads them; other agents can link or read the same folder. Skills run from career-suite and reach the data folder through `CAREER_DATA` / `.career-data`; `npm run --silent data-root` prints its path, `-- --json` its state (no-folder, folder-missing, no-bank, bad-bank, ok); `npm run bank -- init <DIR>` makes a new one.
- `tools/cv-render` renders the CV app's DOCX and PDF. It started as Career Tracker's renderer (Career Tracker's `tools/cvkit`), but no longer has to match Career Tracker's output. After changing it, export a real draft and look at the result.
- CV and letter gates: approve needs a review of the current revision with no code finding (judge flags only when accepted); export needs an approved revision. Keep these gates when changing `apps/cv-letters`.
- A CV draft may cite its fit's (or setup's) Claims plus the Claims the user added to that draft (`added` in its front matter, via `claim add` / the page; never by editing the fit). A Claim the saved draft already cites that a new fit dropped is kept with a `not-in-fit` warning on save; the review's code check flags it until it is added or deleted.
- `npm run cv` (`apps/cv-letters/src/cli.ts`) is the CV app for agents: one command per `api.ts` route, calling the same function. Add a command with every new route; `test/cli-parity.test.ts` checks it. `approve`, `sent`, `claim add` and `learn accept|decline` need `--confirmed-by-user`: pass it only after the user says so in chat for that revision (or Claim, or proposal), never on your own.
- Learn: proposal ids must stay Career Tracker's (`L-` + sha1 of `group|wording|claim|norm(value)`), so its declines in `applications/learn-decisions.toml` still apply. Accepting writes the bank only on the user's click.
- Critique: `apps/cv-letters/src/critique.ts` holds the rules (`RULES`), part weights and the judge prompt; the "CV critique rules" doc describes them for the user. Change both together, bump `CRITIQUE_VERSION`, and run `npm run cv:critique-eval` against the user's ratings. It runs on demand only: never wire it into review, approve or export.
- Review judge: its system prompt is `packages/core/skills/cv-draft/rules.md` ("## Judge instructions"), read by `apps/cv-letters/src/judge.ts`; the letter judge is derived from it in `letter.ts`. `apps/cv-letters/test/judge-rules.test.ts` holds the hashes of both prompts, so a change there needs new hashes. After changing the prompt, `judge.ts` or the code check, run `npm run cv:review-eval`.
- Letter writer: its system prompt is `packages/core/skills/letter/rules.md` ("## Writer instructions"), read by `apps/cv-letters/src/letter.ts`; its hash is in `apps/cv-letters/test/judge-rules.test.ts`, so a change there needs a new hash (draft a few letters with it first). The motivation is the user's words: skills never add a reason to it.
- Draft hook: `.claude/settings.json` runs `apps/cv-letters/src/draft-guard.ts` before Edit/Write/MultiEdit/NotebookEdit and blocks files in the data folder's `cvs/`, letters folder and `motivations/`. CV, letter and motivation changes go through `npm run cv -- draft save` / `letter save` / `motivation save`. Bash writes are not caught: never write those files from Bash.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`i3ur/career-suite`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
