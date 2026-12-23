# @career/core

- Keep it free of React and browser code, so command-line tools and services can import it.
- `src/bank-v3/schemas.ts` (Zod) is the bank's file contract. After changing it, run `npm run schemas`; `schemas/*.json` are generated. The confirmation stamp covers record content, so a changed field can make every record need a new confirmation.
- Records change only through `bank preview` and `bank apply` (`src/bank-v3/proposal.ts`, `transaction.ts`), after the user confirms that exact preview. There is no single-record writer, on purpose.
- `src/data-folder.ts` is the one place that knows the data folder's folder and file names (`dataFolder(root).bank`, `applicationsFolder(dir).tracker`, ...). Ask it for paths; never join a folder name by hand. `src/fields.ts` has the one copy of the entity field helpers (`fieldText`, `fieldList`, ...).
