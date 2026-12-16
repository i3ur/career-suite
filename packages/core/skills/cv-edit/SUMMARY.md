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
- 3 sentences, 45 to 65 words in all. Third person without a subject, or first person without "I". The shape:
  1. **Who, for the core need.** A role noun and what the user does for the job's core need: the work that most must-haves and duties are about, in the posting's terms. The role noun comes from a Claim ("full-stack engineer") or is plain "software engineer": the judge flags a narrower noun from the posting ("backend engineer") that no Claim gives. No level word, no years, no list of technologies. Example: "Software engineer who adds telemetry to production systems and uses it to find problems."
  2. **The two strongest pieces of evidence** for that core need, side by side in one sentence, in new words.
  3. **A theme label and a colon**, then the evidence for the other must-haves that the fit rates strong or partial. Example: "Works hands-on with data: SQL on the production database, and Python and SQL to analyse pipeline output."
- Hedged evidence (prototype, partial, exposure) goes in sentence 3, or is left out.
- No employers, titles or dates.
- It never repeats a CV line. A sentence that follows a bullet's words or structure, even in shorter form, breaks critique rule W3 ("Placement"). Combine facts from two or more Claims instead, or name what they show in fewer, different words.
- It never claims a requirement that the fit marks as a gap.
- No motivation or wish ("seeking", "eager to", "excited to join"). That goes in a cover letter.
- No clichés: "passionate", "proven track record", "results-driven", "team player", "perfect fit".
- Patterns from generic CV guides that the judge flags: years joined to a stack or a role ("Senior X with 8+ years of experience building Y"), "Spearheaded" or "architected" where the Claim says "built", and "scalable" or "high-throughput" with no number.

**Citations**
- Each sentence cites every Claim it uses. A sentence with no Claim is not allowed.
- A Summary line may cite a Claim with `allowed: true`, or with `summary: true` (a tenure or profile Claim) in `draft show --json`.
- Every name, number, level word, verb and scope word comes from a cited Claim. A fact that no Claim states needs `bank-claim` first.

## Where the judge flags the Summary

The judge flags these the most. Check every sentence for them before you save.

- **Tenure figures** (years, from a `CLM-TENURE-…` Claim). A tenure figure gets a sentence of its own, which cites only tenure Claims. Never join it to other work ("Data engineer with 15+ years of …", "drawing on 8 years of …"). Keep every hedge and split in its wording ("about 2 years prototyping"). Leave the years out unless a must-have asks for 10 or more years. Then they go in a short fourth sentence of their own.
- **Dropped hedges.** Keep "about", "prototype", "partial", "contributed" and similar words from the closest wording.
- **Cause words.** Do not say "through", "by", "thanks to", "resulting in" or "to improve" between facts unless one cited Claim states that link. Results from different Claims can stand side by side.
- **Stronger verbs.** Do not write "led" or "owned" where the Claim says "built" or "contributed".

## Common requests

| The user says | You do |
| --- | --- |
| "Make it shorter" | Shorten sentence 3 first. Keep the three-sentence shape and at least 45 words. |
| "Lead with X" | Make X the first sentence, if X is the job's core need and a Claim shows it. If X is a side area, say so in one line and ask again. |
| "Add Y" | Find the Claim that states Y and cite it. If no Claim states Y, use `bank-claim`. |
| "Add the years" | Only when a must-have asks for 10 or more years: a fourth sentence with the tenure wording as it is. |
| "Sounds too generic" | Replace general words with the strongest number or result from the fit's must-have Claims. |
| "Start over" | Use the summary writer (way 1). Ask first if the user edited the top by hand. |
