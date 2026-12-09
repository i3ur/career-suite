# Pick the CV's lines

You fill a skeleton draft (`draft new --skeleton`) with the Claims most relevant to the job, taken from the whole bank, not only the fit. You **pick** lines: each one is an approved wording of the Claims it cites, word for word. New text belongs to `cv-edit`.

Sources, in order of trust:

- **The skeleton's view**, `draft show <JOB-id> --json`: `claims` holds every Claim this CV may cite, each with `wordings` and `approved`. This is the source of truth for what may print.
- **`<data folder>/tag-vocabulary.md`**: the fixed tags, grouped under Skills and Summary headings, with "Also covers" synonyms. Its first lines link to the catalog.
- **`<data folder>/claim-catalog.md`**: one row per Claim with its tags and a short description, grouped by role. It is a shortlist index. Confirm every pick in the view and with `bank show`.

## Steps

1. **Check the catalog is current.** Read the vocabulary and the catalog with the Read tool, in parts (`offset`, `limit`): the catalog is over 30 KB. Compare the catalog's Claim count (its first paragraph: "All N Evidence Bank Claims") with `byKind.claim` from `npm run --silent bank -- stats --json`. If a file is missing or the counts differ, say in one line that the catalog is stale, and use the view's `claims` alone (read each Claim's text there) for steps 2–3.
   Done: you know whether you work from the catalog or from the view.
2. **Turn requirements into tags.** For each fit requirement, must first and then nice, find the vocabulary tags that name it, using "Also covers" for synonyms. Also note the tags for the posting's duties and stack.
   Done: every requirement has its tags, or is marked as having none.
3. **Shortlist.** Start with every Claim the fit cites on a strong or partial line. Add catalog rows whose tags match step 2. Leave out rows marked *(interview only)* or *(application only)*, and rows missing from the view's `claims`. Keep one Claim per fact: when two say the same thing, keep the more specific one.
   Done: each requirement with evidence has its Claims on the shortlist.
4. **Confirm each pick.** In the view: `approved: true`, and pick its best-fitting wording. An unapproved Claim stays off the CV; name it at the end as a candidate for `bank-wording`. Find its role in the catalog's section heading and confirm with `bank show <CLM-id>` → `links` (a `ROLE-…` id, or a project that belongs to a role).
   Done: every shortlisted Claim has a wording and a home (role, Skills, or project), or is dropped with a reason.
5. **Write the edit file** (`draft show <JOB-id> --edit`, in your scratch folder, as in `cv-edit` step 3):
   - **Role bullets** (`roles.<ROLE-id>`): in relevance order, the Claims behind must-haves first. Up to 9 for the role that carries most must-haves, about 5–6 for another recent role, 2–4 for older ones. A role with no relevant Claim keeps its heading only.
   - **Earlier roles** (`condensed`): the oldest roles with no bullets, as one run at the end. See `cv-edit`'s [SECTIONS.md](../cv-edit/SECTIONS.md).
   - **Skills** (`skills`): 4–7 lines, each named after a vocabulary Skills heading, written as `Heading: tag, tag, tag`. Two related headings may share one line (`Performance and profiling: …`), so a tag behind a must-have always finds a place. Use only tags the posting asks for or the picked Claims show. Each line cites every Claim whose catalog row carries one of its tags. A tag keeps the detail and hedges of its Claim's wording (`C++ (working)`, `AWS (CDK, Lambda)`), because the review judge flags a dropped hedge.
   - **Projects** (`projects`): Claims with no role, only when relevant. The name comes from the bank project the Claim links to (`bank show PROJ-…`); with no linked project, take the name the Claim's statement gives (`bank show <CLM-id>`), and name it in the report. Leave `dates` empty unless a cited Claim states the years.
   - Leave `header`, `education`, `languages`, `summary`, `headline` and `descriptor` as they are: the summary writer fills the top next.
   Done: every must-have with a strong or partial fit has at least one line.
6. **Save.** `draft save <JOB-id> --file <edit file> --json`. On `status: 400`, read `error`, fix the edit file and save again.
7. **Keep the record** for the cv-draft skill's report: each Claim you added beyond the fit, with a reason in a few words ("R3 Kubernetes: tag match"), and each unapproved Claim you left out.
