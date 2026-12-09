---
name: learn-next
description: Recommend what to study next. Use when the user says /learn-next, asks what to read/learn now, or wants a suggestion from the library.
---

# /learn-next

Work in `apps/self-education/` of career-suite: run every command and read every path below from that folder.

1. Run `./bin/learn next`. It lists open items marked `today`, then `next`.
2. If it has results (add `-l` for dates and summaries; `./bin/learn show <id>` for the full item): recommend one, preferring items already `started`, then `today`, then `next`; give a one-sentence reason (goal, recency, fits recent topics from `./bin/learn stats`). Mention the runners-up briefly.
3. If it is empty: take `./bin/learn list -p someday -s on-shelf -l`, pick 3 candidates by recency (newest `added`) and tag overlap with recently started/done items (`./bin/learn list --all`). The `-l` output already has added date and summary; use `./bin/learn show <id>` for goal/notes. Show them with a summary line each, then recommend one with a reason.
4. Offer to start the chosen item. On yes: `./bin/learn start <id>` (and `./bin/learn set <id> priority=today` if it was only `someday`, if the user wants). Don't start anything without a yes.
