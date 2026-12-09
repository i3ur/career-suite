---
format: evidence-bank/2
stale_after_months: 12
---

# Evidence Bank

Format evidence-bank/2. One file per entity; YAML frontmatter holds the fields, the body holds free text.
The folder is the status: entity folders hold confirmed entities only, review/ holds what waits for you.

| Folder | Holds |
| --- | --- |
| claims/ | Claims: one fact each, with the wordings it may print in |
| roles/ | Jobs |
| projects/ | Products and projects, at a job or personal |
| stories/ | STAR stories for interviews |
| situation/ | The current job-search situation |
| notes/ | Confirmed notes: the record of each review |
| log/ | Dated work-diary entries |
| review/questions/ | Missing facts to ask you about |
| sources/ | Uploaded CVs and raw stories that entities cite |

Check it with `npm run bank -- check` in career-suite. The JSON Schemas live in career-suite/packages/core/schemas/.
