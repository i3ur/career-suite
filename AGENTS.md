# Agent notes

- No personal data in this repo. Tests use the synthetic bank in `packages/core/test/fixtures/sample-bank`; real data is read from the data folder (`CAREER_DATA` or `.career-data`) at run time only.
- Run `npm run check` after code changes. No CI by design.
- TypeScript runs directly (tsx / vitest); imports use `.ts` extensions; no build step.
- The bank reader must keep matching Career Tracker's Python parser: after changing `packages/core/src/bank`, run `npm run bank:compare` against the real bank.
- Do not commit or push without the user's go-ahead.
- Bank v2 files are written only through `serializeEntity`/`writeEntity` (or fixed with `bank fmt`), so they stay in canonical form. Run `npm run bank -- check` on a v2 bank after changing it.
- The Zod schemas in `src/bank-v2/schemas.ts` are the Bank v2 contract. After changing one, update the field order in `src/bank-v2/kinds.ts` and run `npm run schemas`; never edit `packages/core/schemas/*.json` by hand.
- UI: React, served by Vite through `npm start` (no build step). Shared components and styles live in `packages/ui` (`@career/ui`); use its components and `--ck-*` colour tokens rather than new ones, and move a component there once a second app needs it. UI tests render to static markup (`react-dom/server`), no browser needed.
- `packages/core` stays free of React and browser code, so command-line tools and services can use it.
- `services/gap-checker` is used over HTTP by `~/work/gap-checker` (its page and eval), which keeps a copy of the response types in `src/lib/gap-service.ts`: change both together, and run Gap Checker's eval (`pnpm eval`) after changing the prompt or the bank rendering.
- Agent skills for the data folder live in `packages/core/skills/<name>/SKILL.md`; career-data links each one from `.claude/skills/<name>`. Edit them here, never through the link.
- `tools/cv-render` renders the CV app's DOCX and PDF; it started as Career Tracker's renderer (`tools/cvkit` layout, render, qa, font, pdf_fonts). Career Tracker's CV commands retired in 1.7, so it no longer has to match Career Tracker's output: run `npm run cv-render:test` after changing it, and export a real draft to look at the result.
- CV lifecycle (1.7): approve needs a review of the current revision with no code finding (judge flags only when accepted); export needs an approved revision; mark sent copies the files to `cvs/versions/`. Generic CVs come from setups in `cvs/setups/`.
- Cover letters (1.8): a letter is for a saved job and starts from your motivation (`motivations/MOT-<job>.md`, your words, not the bank). The agent drafts from the motivation and the job's fit Claims; every paragraph cites `MOT-…` and/or Claims. Review (code check + judge, which also reads the motivation), approve, export (`python -m cvrender letter`) and mark sent work as for a CV, under `letters/`.
- Learn (1.9): `@career/core` learn.ts proposes Claim wordings from sent CVs (Career Tracker precedent.toml `wording` edits + `cvs/versions` sent CVs). Proposal ids must stay Career Tracker's (`L-` + sha1 of `group|wording|claim|norm(value)`), so its declines in applications/learn-decisions.toml still apply. Accepting writes the bank only on the user's click.
- Critique (1.10): `apps/cv-letters/src/critique.ts` holds the rules (RULES), part weights and the judge prompt; the "CV critique rules" doc describes them for the user. Change both together, bump `CRITIQUE_VERSION`, and run `npm run cv:critique-eval` against the user's ratings. It is on demand only: never wire it into review, approve or export.
