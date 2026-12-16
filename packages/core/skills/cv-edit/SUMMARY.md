# The top: headline, descriptor and Professional Summary

Read this when a change touches the headline, the descriptor or the Professional Summary, or when a review finding has `at` `summary.<n>`. The steps (edit file, save, review) stay those of SKILL.md.

In the edit file:

- `headline`: one line under the name, for example `Senior Backend Engineer`.
- `descriptor`: the line under it, 3 to 5 items joined by ` · `, for example `Unity/C# · Real-Time Systems · Performance`.
- `summary`: the Professional Summary, one `{ "text", "claims" }` line per sentence.

The headline and descriptor cite no Claim, and the review does not check them. You check them yourself (see "Rules").

## Two ways to change the top

1. **Write it again with the summary writer.** Use this when the user wants a new top as a whole, or when the bank or the fit changed since the draft (new Claims, a new fit check). Run `draft summary <JOB-id> --revision <draft.revision> --json`. It takes about a minute (one Opus call); say so first. It makes a new revision with a new headline, descriptor and Summary, and keeps every other line.
   - It replaces all three, and drops the user's own edits to them. If the user edited them by hand, ask first.
   - You cannot give it instructions. To steer the result ("lead with backend", "shorter"), edit it by hand after it runs.
   - Then run the review (SKILL.md step 7).
2. **Edit by hand.** Use this for one change, such as a shorter Summary, another opening, one sentence out, or a new headline word. Change the edit file (SKILL.md steps 3 to 6).

## Rules

These are the summary writer's rules (`cv-draft/rules.md`, "Summary writer instructions"). A hand edit keeps them too.

**Headline**
- 2 to 5 words. It names the role the user would hold in this job, not the user's last title.
- A level word (Junior, Senior, Lead, Staff, Principal, Head) is never above the level in the job title. When the job title has no level word, the headline has none. When it has one, use that level at most, and only when a Role's title Claim gives that level or a higher one.
- If the user asks for a higher level than this allows, say why in one line and do not change it. The critique also gives rule T1 a score of 0 for it.

**Descriptor**
- 3 to 5 short items joined by ` · `.
- Each item is an area or technology that a Claim names, and that matters for this job.

**Professional Summary**
- 2 to 4 sentences, 45 to 90 words in all. Write it in the third person without a subject, or in the first person without "I" ("Backend engineer with …", "Builds …").
- The first sentence says who the user is for the job's core need: the work that most of the must-have requirements are about. Then give the two or three strongest pieces of evidence for those must-haves.
- Put hedged evidence (prototype, partial, exposure) after the strong evidence, or leave it out. Never put it in the first sentence.
- It sums up and connects. It does not list employers, titles or dates.
- It never repeats a CV line. A sentence that follows a bullet's words or structure, even in shorter form, breaks critique rule W3 ("Placement"). Combine facts from two or more Claims instead, or name what they show in fewer, different words.
- It never claims a requirement that the fit marks as a gap.
- No motivation or wish ("seeking", "eager to", "excited to join"). That goes in a cover letter.
- No clichés: "passionate", "proven track record", "results-driven", "team player", "perfect fit".

**Citations**
- Each sentence cites every Claim it uses. A sentence with no Claim is not allowed.
- A Summary line may cite a Claim with `allowed: true`, or with `summary: true` (a tenure or profile Claim) in `draft show --json`.
- Every name, number, level word, verb and scope word comes from a cited Claim. A fact that no Claim states needs `bank-claim` first.

## Where the judge flags the Summary

The judge flags these the most. Check every sentence for them before you save.

- **Tenure figures** (years, from a `CLM-TENURE-…` Claim). A tenure figure gets a sentence of its own, which cites only tenure Claims. Never join it to other work ("Data engineer with 15+ years of …", "drawing on 8 years of …"). Keep every hedge and split in its wording ("about 2 years prototyping"). When in doubt, leave the years out: a Summary does not need them.
- **Dropped hedges.** Keep "about", "prototype", "partial", "contributed" and similar words from the closest wording.
- **Cause words.** Do not say "through", "by", "thanks to", "resulting in" or "to improve" between facts unless one cited Claim states that link. Results from different Claims can stand side by side.
- **Stronger verbs.** Do not write "led" or "owned" where the Claim says "built" or "contributed".

## Common requests

| The user says | You do |
| --- | --- |
| "Make it shorter" | Remove the weakest sentence, or join two sentences into one. Keep at least 2 sentences and 45 words. |
| "Lead with X" | Make X the first sentence, if X is the job's core need and a Claim shows it. If X is a side area, say so in one line and ask again. |
| "Add Y" | Find the Claim that states Y and cite it. If no Claim states Y, use `bank-claim`. |
| "Remove the years" | Remove the tenure sentence and its tenure Claims. |
| "Sounds too generic" | Replace general words with the strongest number or result from the fit's must-have Claims. |
| "Start over" | Use the summary writer (way 1). Ask first if the user edited the top by hand. |
