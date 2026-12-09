---
name: learn-intake
description: Add new material to the library. Use when the user says /learn-intake, drops files into inbox/ or books/, adds URLs to inbox/inbox.md, or asks to process/catalogue new books or links.
---

# /learn-intake

Work in `apps/self-education/` of career-suite: run every command and read every path below from that folder.

Turn unprocessed files and URLs into library items. Never touch binaries except moving an inbox file, and only with the user's consent.

1. **Find candidates**
   - Files: list `inbox/*` and `books/*` (ignore `.gitkeep`, `inbox.md`). Referenced files: `grep -rh '^file:' library/`. Candidates are files whose `books/…`/`inbox/…` path is not referenced.
   - URLs: lines in `inbox/inbox.md` starting with `http` (text after the URL is a note from the user). Skip URLs already in `grep -rh '^url:' library/`.
   - If there is nothing, say so and stop.
2. **Gather facts**
   - PDFs: `uv run -q tools/pdf_meta.py <file>...` (JSON: pages, metadata, opening text). Don't trust metadata blindly; check against the opening text.
   - URLs: fetch the page (WebFetch) for title, author, what it is about.
   - Existing vocabulary: `./bin/learn stats` (tags) and `./bin/learn list --all` (avoid duplicate ids/items).
3. **Propose** one table row per candidate: `id` (2–5 word kebab slug, readable, unique), `title` (clean, no file-name noise), `author`, `type` (book for PDFs of books/guides, link for web pages), `tags` (2–4, reuse existing ones, add new only when needed), one-line `summary`, and for inbox files the target path. Then **stop and wait for the user's OK or edits.**
4. **Create** (after approval). Files in `inbox/` are moved to `books/` with `mv` first, only if the user agreed; otherwise leave them and reference `inbox/…`. Then per item:
   ```
   ./bin/learn add <books/file.pdf | url> --id <id> --title "<title>" --type <type> --tags a,b --no-fetch
   ./bin/learn set <id> author="<author>" summary="<one line>"
   ```
   New items are `on-shelf` + `someday`; keep it so (triage sets priority). Quote values with spaces.
5. **Clean up**: delete processed URL lines from `inbox/inbox.md` (keep the header text).
6. **Verify**: `./bin/learn list --all` shows the new items without warnings, then `./bin/learn build`. Report what was added and anything skipped.
