# Projects and Earlier roles

Both are fields of the edit file. Left out of it, they stay as they are; an empty list removes them all.

## `projects`

The Projects section, printed after the experience: personal projects, whose facts belong to no role.

- Each project has a `name` (the exact name in the bank), its citation in `claims` (`PROJECT-….name`), `dates` (`"2025–Present"` or `""`) and its lines in `bullets`.
- The review checks the name and dates against what the project's `claims` cite (`at`: `project.<n>`). A year needs a cited fact that states it; otherwise leave `dates` empty.
- A line whose facts belong to a role is a finding there: put it under that role.
- To move a line from `skills` to a project, delete it there and add it under the project.

## `condensed`

The oldest roles printed as one "Earlier roles" line (titles, companies, years) instead of a heading each.

- Only a run of the oldest roles, each with no bullets: delete their bullets first.
- Only roles of this draft (`roles` in the edit file).
- Their headings and dates are still checked; `draft show --json` → `earlier` shows the line.
- Remove an id to print its heading again.
