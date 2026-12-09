# Projects and Earlier roles

Both are fields of the edit file. Left out of it, they stay as they are; an empty list removes them all.

## `projects`

The Projects section, printed after the experience: personal projects whose lines cite Claims with no role (for example `CLM-SKILL-CAREER-TOOL-01`).

- Each project has a `name` (the user's words, up to 80 characters), optional `dates` (`"2025–Present"` or `""`) and at least one line.
- The review checks the name and dates against the Claims the project's lines cite (`at`: `project.<n>`). Write a year only when a cited Claim states it; otherwise leave `dates` empty.
- A line that cites a role's Claim gets a `project-role` warning: put it under that role.
- To move a line from `skills` to a project, delete it there and add it under the project.

## `condensed`

The oldest roles printed as one "Earlier roles" line (titles, companies, years) instead of a heading each.

- Only a run of the oldest roles, each with no bullets: delete their bullets first.
- Only roles of this draft (`roles` in the edit file). A draft from before `condensed` may have a hand-written "Earlier roles" heading with no role id (code finding at `role.`, save error "Not a Role of this draft"): an edit cannot fix it. Tell the user, and offer a new draft through `cv-draft`, which drops all edits to this one.
- Their headings and dates are still checked; `draft show --json` → `earlier` shows the line.
- Remove an id to print its heading again.
