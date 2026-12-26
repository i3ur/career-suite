# Pick the CV's lines

You fill a skeleton draft (`draft new --skeleton`) with the evidence most relevant to the job, taken from the whole bank, not only the fit. You **pick** lines: each one is an approved Wording, word for word, with all its citations. New text is a new Wording (`bank-wording`).

Your source is the skeleton's view, `draft show <JOB-id> --json`. `availableWordings` holds every text you may pick, each with its `claims` (citations), `section`, and `role` or `project`. `claims` holds the facts themselves. The view is long, so read the saved JSON in parts.

## Steps

1. **Read the requirements.** List the fit's requirements, must first and then nice, with the posting's duties and the role's stack (`roleStack` in `jobs show <JOB-id> --json`; an older job has one mixed `stack`), each in a few key terms (technologies, practices, domains). Leave out the company's stack (`companyStack`): it is not this job's.
   Done: every requirement has its key terms.
2. **Shortlist.** Start with every fact the fit cites on a strong or partial line. Then read every text in `availableWordings` and add each one that shows a key term from step 1, or the same skill under another name. Keep one text per fact: when two say the same thing, keep the more specific one.
   Done: you read every available Wording, and each requirement with evidence has its texts on the shortlist.
3. **Place each pick.** Its `role` or `project` says where it goes. No `role` on an experience text means the bank allows several: ask the user which one, and let them approve the Wording with that role (`bank-wording`). A useful fact without a Wording stays off the CV; name it at the end.
   Done: every shortlisted text has a home (role, Skills, or project), or is dropped with a reason.
4. **Write the edit file** (`draft show <JOB-id> --edit`, in your scratch folder, as in `cv-edit` step 3):
   - **Role bullets** (`roles.<ROLE-id>`): in relevance order, the lines behind must-haves first. Up to 9 for the role that carries most must-haves, about 5–6 for another recent role, 2–4 for older ones. A role with no relevant line keeps its heading only.
   - **Earlier roles** (`condensed`): the oldest roles with no bullets, as one run at the end. See `cv-edit`'s [SECTIONS.md](../cv-edit/SECTIONS.md).
   - **Skills** (`skills`): 4–7 lines. Pick the texts with `section: "skills"` that the posting asks for or the picked lines show. Keep their detail and limits (`C++ (working)`, `AWS (CDK, Lambda)`): the judge flags a dropped limit.
   - **Projects** (`projects`): texts with `section: "projects"`, only when relevant. Give the project's exact `name` and cite it in the project's `claims` (`PROJECT-….name`). Leave `dates` empty unless a cited fact states them.
   - Leave `header`, `education`, `languages`, `summary`, `headline` and `descriptor` as they are: the summary writer fills the top next.
   Done: every must-have with a strong or partial fit has at least one line.
5. **Save.** `draft save <JOB-id> --file <edit file> --json`. On `status: 400`, read `error`, fix the edit file and save again.
6. **Keep the record** for the cv-draft skill's report: each line you added beyond the fit, with a reason in a few words ("R3 Kubernetes"), and each useful fact you left out because it has no Wording.
