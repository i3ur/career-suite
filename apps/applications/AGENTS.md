# Applications: agent notes

- TypeScript, run with `tsx` from the career-suite root through the `npm run applications*` scripts (`src/cli.ts`). Its tests are part of `npm test`.
- `tracker.json` in `<data>/applications/` is the source; `tracker.md` is an export the scan writes. Keep the tracker.json shape: the dashboard page (`web/index.html`), the skills and `mark-sent` read it.
- A row's CV is only its `cv_file`, which the user names. The scan never guesses a CV from file names.
- Interview prep reads the bank with `@career/core` (`v3.readBankV3`) and the requirement list from the saved job in `<data>/jobs/`. `@career/gap-checker` says whether the job's fit check is current. Don't copy bank reading code here.
- Tests use temp folders and core's synthetic bank. Never put real names, employers or CV files in tests: use Ada Example, Acme, Northwind. Never write the user's data from tests.
- Skills: `skills/applications-tracker`, `skills/interview-prep`.
