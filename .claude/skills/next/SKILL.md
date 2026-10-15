---
name: next
description: Recommend what to study next. Use when the user says /next, asks what to read/learn now, or wants a suggestion from the library.
---

# /next

1. Run `./bin/learn next`. It lists open items marked `today`, then `next`.
2. If it has results: recommend one, preferring items already `started`, then `today`, then `next`; give a one-sentence reason (goal, recency, fits recent topics from `./bin/learn stats`). Mention the runners-up briefly.
3. If it is empty: take `./bin/learn list -p someday -s on-shelf`, pick 3 candidates by recency (newest `added`) and tag overlap with recently started/done items (`./bin/learn list --all`). Show them with a summary line each, then recommend one with a reason.
4. Offer to start the chosen item. On yes: `./bin/learn start <id>` (and `./bin/learn set <id> priority=today` if it was only `someday`, if the user wants). Don't start anything without a yes.
