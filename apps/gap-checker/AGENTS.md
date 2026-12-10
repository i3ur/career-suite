# Gap Checker page

- The page (`src/client/GapApp.tsx`, served by the home screen at `/gap`) and the eval (`eval/`). The logic (bank, report, citation check, posting fetch) lives in `services/gap-checker`.
- `src/api.ts` is the `/api/gap` handler the home server mounts; it passes requests on to the service through `src/gap-service.ts`, which mirrors the service's response types: keep them in step.
- The eval's postings, labels and runs are personal: they live in `eval/local/` (gitignored). Never copy postings or bank data into the repo.
