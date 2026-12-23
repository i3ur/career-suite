# Self Education (apps/self-education)

Personal tracker for things I want to learn from: books (local PDFs), links, videos, podcasts, courses, projects. Markdown files with YAML frontmatter are the source of truth; a TypeScript core + CLI (`learn`) reads and writes them, and `learn build` generates a static dashboard.

## Data model

One item = `library/<type>/<id>.md` (frontmatter + free-form Markdown notes). Schema: `src/core/schema.ts` (`./bin/learn schema` prints JSON Schema).

- `type`: book | link | video | podcast | course | project
- `status`: `on-shelf` (default) | `started` | `done` | `dropped`
- `priority`: `today` (read today) | `next` (should be next) | `someday` (interesting, maybe sometime; default) | `note` (just keep a note)
- `id`: short 2–5 word kebab slug, e.g. `unity-profiling-guide`; also the file name
- `title`, `author`, `summary` (one line), `tags` (lowercase kebab, reuse existing ones: see `./bin/learn stats`), `goal` (why I'm reading it)
- `url` (web source) or `file` (path to a local binary relative to the files root, e.g. `books/foo.pdf`)
- `added`, `started`, `finished`: YYYY-MM-DD, set by the CLI
- `related`: ids of related items

## Where things live

- `library/`, `books/`, `inbox/` — your data. When `CAREER_DATA` (or the gitignored `.career-data` file in the career-suite root) is set, they live in the shared data folder (`~/work/career-data/library/`, `books/`, `inbox/`) and `file:` paths are relative to it. Here they are gitignored links to those folders, so the paths below work from this app folder. Without a data folder they are plain folders here. `site/` is always generated here
- `books/` — PDF binaries; items point at them via `file:`. Not in git (the data folder ignores them too)
- `inbox/` — drop zone for new files; `inbox/inbox.md` holds URLs to process
- `site/` — generated dashboard, gitignored
- `src/core` shared logic, `src/cli` the CLI, `src/site` dashboard builder, `src/server` local web app + JSON API (`learn serve`; `/api` contract is relied on by the Chrome extension, don't change shapes), `tools/pdf_meta.py` PDF metadata (`uv run -q tools/pdf_meta.py FILE...`)
- `skills/` — `/learn-intake`, `/learn-triage`, `/learn-next`

## Rules

- Change items with `./bin/learn` (`add`, `set`, `start`, `done`, `drop`, `shelve`, `rename`) rather than hand-editing, whenever a command exists. Hand-edit only the Markdown notes body.
- Never rename, move or delete binaries in `books/`; ids and titles are independent of file names.
- `LEARN_ROOT=/some/copy ./bin/learn ...` runs the CLI against a scratch copy of the repo layout; use it for experiments.
- Don't commit unless asked.
- Run `npm run check` from the career-suite root after code changes; `npm run learn -- <command>` there is the same as `./bin/learn` here.

## Commands

```
./bin/learn list [--all] [-l|--long] [-s status] [-p priority] [--tag t] [-q text]
./bin/learn show <id>   # all fields + notes of one item
./bin/learn next | stats | build
./bin/learn serve [--port 7878] [--open]   # web app with write actions, 127.0.0.1 only

# from the career-suite root
npx vitest run apps/self-education
npm run typecheck
```
