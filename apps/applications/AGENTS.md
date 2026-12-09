# Applications: agent notes

- Python 3.14, standard library only, run with `uv`. Run commands from the career-suite root with the `npm run applications*` scripts; `npm run check` runs these tests too.
- Tests use temp folders and the fixture bank in `tests/fixtures/`. Never put real names, employers or CV files in tests: use Ada Example, Acme, Northwind.
- The data folder is read through `tools/data_paths.py` (CAREER_DATA, else `.career-data` in the career-suite root). Never write the user's data from tests.
- `tools/validate_bank.py` and `tools/bank_store.py` read Bank v2 for interview prep. The bank's own checks are `npm run bank -- check` in TypeScript; don't grow this Python copy, port it instead.
- Skills: `skills/applications-tracker`, `skills/interview-prep`.
