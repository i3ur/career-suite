# The Skills section

Read this when a change touches the Skills section, or when a review finding has `at` `skills.<n>`. The steps (edit file, save, review) stay those of SKILL.md.

In the edit file, `skills` is a list of `{ "text", "claims" }` lines, each written as `Heading: item, item, item`.

## Rules

- **4 to 7 lines.** Remove items and lines that do not serve this job (for example game items on a web job). No item is printed twice.
- **Headings** come from this list (`cv-draft/SELECTION.md`): Programming languages; Engines and Unity; Game development; Web and backend; Cloud, DevOps and release; AI; Testing and quality; Performance; Profiling tools; Platforms; Architecture and design; Product and UX; Leadership and process. Two related headings can share one line (`Performance and profiling: …`).
- **Items.** An item is a technology or practice named in the wording of a cited Claim, in its usual CV spelling. Use only items that the posting asks for or that the picked Claims show.
- **Hedges stay.** An item keeps the detail and hedge of its wording (`C++ (working)`, `AWS (CDK, Lambda)`). The judge flags a dropped hedge. If the user does not want a level next to an item (critique rule S1), remove the item. Do not remove only the hedge.
- **No self-rating** that a Claim does not give: no "expert", "advanced", "deep" or years per item.
- **Citations.** Each line cites every Claim whose wording names one of its items. A line with no Claim fails the code check.

## Changes

- **Reorder, regroup or remove** items and lines: this is always allowed. After you move an item to another line, move its Claim id with it. Remove a Claim id from a line when none of the line's items comes from it any more.
- **Add an item.** Find a Claim whose wording names it: look at `claims` in `draft show <JOB-id> --json`, or `bank show <CLM-id>`. Add the item and cite that Claim.
  - The Claim is not allowed for this draft: see [CLAIMS.md](CLAIMS.md).
  - No Claim names it: the item needs a Claim from the user's own words first (`bank-claim`). Say so and leave it out. Do not add an item because the posting asks for it.
- **Item in Skills only.** Each item that the job asks for should also show in a role line, so a reader sees the work and not only the keyword (critique rule S3). When you add such an item, look for a role line that shows it. If there is none, offer one from the same Claim (see [EXPERIENCE.md](EXPERIENCE.md)).
- **Role facts stay in the roles.** A result, a number or a team size goes in a role line, not in Skills (critique rule W3).

## Common requests

| The user says | You do |
| --- | --- |
| "Too long" | Remove the items that are least relevant to this job, then join small lines. Aim for 4 to 7 lines. |
| "Add X" | Find the Claim that names X (see "Add an item"). |
| "Put X first" | Move X to the front of its line, or move its line to the top. |
| "Remove the levels" | Remove the items that have a hedge, or keep them with the hedge. Never print them without it. |
| "Group differently" | Use headings from the list. Move each item's Claim ids with it. |
