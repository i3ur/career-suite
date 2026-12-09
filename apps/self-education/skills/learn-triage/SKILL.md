---
name: learn-triage
description: Decide priorities for the backlog. Use when the user says /learn-triage, wants to sort or prioritise someday items, clean up the shelf, or review stale started items.
---

# /learn-triage

Work in `apps/self-education/` of career-suite: run every command and read every path below from that folder.

Walk the backlog and set priorities; the user decides every item.

1. **Stale started items first**: `./bin/learn list -s started`. For each whose `started` date is more than 30 days ago (`./bin/learn list -s started -l` shows the dates), ask: keep / shelve (`./bin/learn shelve <id>`) / drop (`./bin/learn drop <id>`).
2. **Someday items**: `./bin/learn list -p someday -s on-shelf -l` (shows added date and summary); order newest `added` first. Take batches of 5. Use `./bin/learn show <id>` if you need the goal or notes.
3. For each item in a batch show: id, title, tags, summary, added date (all in the `-l` output). Ask for one of:
   - `today` / `next` / `someday` (keep) / `note` → `./bin/learn set <id> priority=<value>`
   - `drop` → `./bin/learn drop <id>`
   - `skip` → leave untouched
   Accept a whole batch answered at once (e.g. "1 next, 2 drop, 3-5 skip"). Don't decide for the user; you may add a one-line suggestion.
4. After each batch, apply the changes, then ask whether to continue.
5. Finish with a count of changes and `./bin/learn next`; run `./bin/learn build` if anything changed.
