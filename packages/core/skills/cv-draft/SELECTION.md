# Pick the CV's lines

You fill a skeleton draft (`draft new --skeleton`) with the Claims most relevant to the job, taken from the whole bank, not only the fit. You **pick** lines: each one is an approved wording of the Claims it cites, word for word. New text belongs to `cv-edit`.

Your source is the skeleton's view, `draft show <JOB-id> --json`: `claims` holds every Claim this CV may cite, each with `text`, `wordings` and `approved`. It is the source of truth for what may print. Read all of it: it is about 80 KB, so read the saved JSON in parts.

## Steps

1. **Read the requirements.** List the fit's requirements, must first and then nice, with the posting's duties and stack, each in a few key terms (technologies, practices, domains).
   Done: every requirement has its key terms.
2. **Shortlist.** Start with every Claim the fit cites on a strong or partial line. Then read every Claim's `text` in the view and add each one that shows a key term from step 1, or the same skill under another name. Keep one Claim per fact: when two say the same thing, keep the more specific one.
   Done: you read every Claim in the view, and each requirement with evidence has its Claims on the shortlist.
3. **Confirm each pick.** In the view: `approved: true`, and pick its best-fitting wording. An unapproved Claim stays off the CV; name it at the end as a candidate for `bank-wording`. Find its role with `bank show <CLM-id>` → `links` (a `ROLE-…` id, or a project that belongs to a role).
   Done: every shortlisted Claim has a wording and a home (role, Skills, or project), or is dropped with a reason.
4. **Write the edit file** (`draft show <JOB-id> --edit`, in your scratch folder, as in `cv-edit` step 3):
   - **Role bullets** (`roles.<ROLE-id>`): in relevance order, the Claims behind must-haves first. Up to 9 for the role that carries most must-haves, about 5–6 for another recent role, 2–4 for older ones. A role with no relevant Claim keeps its heading only.
   - **Earlier roles** (`condensed`): the oldest roles with no bullets, as one run at the end. See `cv-edit`'s [SECTIONS.md](../cv-edit/SECTIONS.md).
   - **Skills** (`skills`): 4–7 lines, written as `Heading: item, item, item`. Take each heading from this list: Programming languages; Engines and Unity; Game development; Web and backend; Cloud, DevOps and release; AI; Testing and quality; Performance; Profiling tools; Platforms; Architecture and design; Product and UX; Leadership and process. Two related headings may share one line (`Performance and profiling: …`), so an item behind a must-have always finds a place. An item is a technology or practice named in a cited Claim's wording, in its usual CV spelling, and keeps that wording's detail and hedges (`C++ (working)`, `AWS (CDK, Lambda)`), because the review judge flags a dropped hedge. Use only items the posting asks for or the picked Claims show. Each line cites every Claim whose wording names one of its items.
   - **Projects** (`projects`): Claims with no role, only when relevant. The name comes from the bank project the Claim links to (`bank show PROJ-…`); with no linked project, take the name the Claim's statement gives (`bank show <CLM-id>`), and name it in the report. Leave `dates` empty unless a cited Claim states the years.
   - Leave `header`, `education`, `languages`, `summary`, `headline` and `descriptor` as they are: the summary writer fills the top next.
   Done: every must-have with a strong or partial fit has at least one line.
5. **Save.** `draft save <JOB-id> --file <edit file> --json`. On `status: 400`, read `error`, fix the edit file and save again.
6. **Keep the record** for the cv-draft skill's report: each Claim you added beyond the fit, with a reason in a few words ("R3 Kubernetes"), and each unapproved Claim you left out.
