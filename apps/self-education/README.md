# Self Education

A personal library for everything I want to learn from: books, links, videos, podcasts, courses and practice projects. Each item is a small Markdown file in your data folder. The `learn` CLI reads and changes those files, `learn build` turns them into a dashboard page, and Claude skills handle the fiddly parts (cataloguing new material, prioritising, picking what's next).

## Setup

Requires Node 22.18+ and, for PDF metadata, [uv](https://docs.astral.sh/uv/). Install from the career-suite root, which also sets up the data folder (see [Get started](../../README.md#get-started) in the root README):

```bash
npm install
npm run learn -- list          # any `learn` command, from the career-suite root
```

For a `learn` command on your `PATH`, run `npm link` in `apps/self-education` (undo with `npm unlink -g @career/self-education`). It always works on the same library, whichever folder you run it from. Without it, run `./bin/learn` from `apps/self-education`. Examples below use `learn`.

## Core ideas

Every item has a **status** (where it is) and a **priority** (how much you want it).

| Status | Meaning |
|---|---|
| `on-shelf` | Saved, not started (default) |
| `started` | Reading / watching / working on it |
| `done` | Finished |
| `dropped` | Abandoned on purpose (kept for the record) |

| Priority | Meaning |
|---|---|
| `today` | Read today |
| `next` | Should be next |
| `someday` | Interesting, maybe sometime (default) |
| `note` | Just keep a note of it (tools, references) |

Each item has a short **id** like `unity-profiling-guide`. It's the file name and what you type in commands. Types: `book`, `link`, `video`, `podcast`, `course`, `project`.

Changing status fills in dates for you: `start` sets `started`, `done`/`drop` set `finished`, `shelve` clears both.

## Daily use

**What should I do now?**
```bash
learn next                 # today items, then next items
```

**Start and finish something**
```bash
learn start dotnet-interview-prep-guide
learn done dotnet-interview-prep-guide
```

**Save something new**
```bash
learn add https://example.com/great-article                  # type and title guessed
learn add https://youtu.be/abc123 -p next --tags ai-agents   # becomes a video
learn add books/new-book.pdf --id short-id --title "Proper Title"
```
URLs get their page title fetched (use `--no-fetch` offline). Files must be inside the files root (the data folder, or this app folder without one), normally in `books/`. Duplicates are refused.

**Change things**
```bash
learn set neovim priority=note
learn set five-dysfunctions-of-a-team tags=leadership,teams author="Patrick Lencioni"
learn set some-id goal=null                  # null or empty clears a field
learn drop some-id                           # or: shelve, start, done
learn rename long-generated-id short-id      # also fixes `related` links
```

**Look around**
```bash
learn list                       # open items (started + on-shelf)
learn list -l                    # ...with dates and summaries
learn list --all                 # include done and dropped
learn list -p today,next         # filter by priority
learn list -t book --tag unity   # by type and tag
learn list -q interview          # text search
learn show unity-profiling-guide # everything about one item, plus notes
learn stats                      # counts, done this month, top tags
```
Filters combine; `-s`, `-p` and `-t` take comma lists.

**Dashboard**
```bash
learn build --open
```
Writes `site/index.html`: a "Next up" strip, items grouped by status, and filters by type, priority, tag and text. The filter is kept in the URL, so you can bookmark a view. Book titles link to the local PDFs. Re-run `build` after changes; the page is generated, never edited.

## Web app

```bash
learn serve --open        # http://127.0.0.1:7878, Ctrl-C to stop; --port to change
```
Same look as the dashboard, but live and editable: start / done / drop / shelve buttons, a priority dropdown, an Edit panel for tags and Markdown notes, and an "Add URL" box (the page title is fetched for you). Changes are written straight to the Markdown files; there is no build step. It listens on 127.0.0.1 only.

It also exposes a small JSON API (used by the Chrome extension), all under `/api`:

| Request | Result |
| --- | --- |
| `GET /api/items` | all items; filters `status`, `priority`, `type`, `tag`, `q`, `url` (exact) |
| `GET /api/items/:id` | one item, or 404 |
| `POST /api/items` | `{source, title?, priority?, tags?, type?, id?}` → 201, 409 `{error, id}` if already tracked, 400 |
| `PATCH /api/items/:id` | partial fields (status, priority, tags, title, author, goal, summary, type, url, file) and/or `notes` |
| `GET /api/health` | `{ok: true, version}` |

An item is `{meta, notes, path}`; errors are `{error}`. Writes must be `Content-Type: application/json` and may only come from the page itself or a `chrome-extension://` origin; other websites get 403. `GET /files/:id` serves an item's local file (only from inside the files root).

## With Claude Code

Open Claude Code in career-suite. [AGENTS.md](AGENTS.md) holds this app's conventions, and three skills are available:

- **`/learn-intake`** catalogues new material. Drop PDFs in `inbox/` or `books/`, or paste URLs into `inbox/inbox.md`, then run it. Claude reads each file or page, proposes id, title, author, tags and a one-line summary, and waits for your OK before adding anything.
- **`/learn-triage`** goes through `someday` items five at a time. Answer a whole batch in one line, e.g. `1 next, 2 note, 3 drop, 4-5 skip`. It also asks about items started more than 30 days ago.
- **`/learn-next`** recommends one thing to do now, with a reason, and offers to start it.

## Chrome extension

`extension/` holds a Manifest V3 extension that saves the current tab, or a ticked selection of the window's tabs, into the library with a chosen priority and tags. It talks to `learn serve`; if the server is down it can copy the URLs for `inbox/inbox.md` instead. Install and usage: [extension/README.md](extension/README.md).

## Item files

Items live in `library/<type>/<id>.md`. The YAML header holds the fields; anything below it is your notes, free Markdown.

```markdown
---
id: five-dysfunctions-of-a-team
type: book
title: The Five Dysfunctions of a Team
author: Patrick Lencioni
file: books/lencioni.pdf
status: on-shelf
priority: someday
tags:
  - leadership
  - teams
added: 2025-02-16
summary: Leadership fable on the five behaviours that undermine teams (242 pages).
related:
  - overcoming-five-dysfunctions
---

My notes go here.
```

Fields left at their default are omitted. Prefer `learn` commands for field changes (they validate input and keep dates right). Editing the notes by hand is the normal way to take notes. If a file is broken, `learn` warns about that file and keeps working with the rest. `learn schema` prints every field and its allowed values.

## Folders

| Path | What | In git |
|---|---|---|
| `library/` | Item files, the source of truth. A link to `<data folder>/library` | no |
| `books/` | PDFs and other binaries; items point at them via `file:`. A link to `<data folder>/books` | no |
| `inbox/` | Drop zone for new files; `inbox/inbox.md` for URLs. A link to `<data folder>/inbox` | no |
| `site/` | Generated dashboard | no |
| `src/core/` | Shared logic: schema, store, queries, stats | yes |
| `extension/` | Chrome extension (plain JS) | yes |
| `src/cli/`, `src/site/` | The `learn` CLI and the dashboard builder | yes |
| `tools/pdf_meta.py` | PDF page count, metadata and opening text as JSON | yes |
| `skills/` | `/learn-intake`, `/learn-triage`, `/learn-next` (linked from `packages/core/skills`) | yes |

## Tips

- **Shared data folder:** set `CAREER_DATA=~/work/career-data` (or write that path into the `.career-data` file in the career-suite root) and items, PDFs and the inbox live in `~/work/career-data/library/`, `books/` and `inbox/`, next to the Evidence Bank. Link them into this app folder so `./bin/learn add books/…` and the skills find them:

  ```bash
  for d in library books inbox; do ln -s ~/work/career-data/$d $d; done
  ```

  Keep `books/` out of the data folder's git (add it to its `.gitignore`): PDFs are large and need no history.
- **Try things safely:** `LEARN_ROOT=/tmp/copy learn ...` runs against a copy of the repo layout instead of the real library.
- **Book files are never renamed:** an item's id and title are independent of the file name, so `book2.pdf` can stay `book2.pdf`.
- **Commit your library changes in the data folder's git repo.** Its history is your reading log, and your undo.

## Development

From the career-suite root:

```bash
npm run check       # typecheck and tests of every app
```

From `apps/self-education`:

```bash
uv run tools/pdf_meta.py books/*.pdf --chars 500
```
