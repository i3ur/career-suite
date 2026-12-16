# Professional Experience: role bullets

Read this when a change touches the bullets under a role, or when a review finding has `at` `role.<ROLE-id>.<n>`. Projects and "Earlier roles" are in [SECTIONS.md](SECTIONS.md). The steps (edit file, save, review) stay those of SKILL.md.

In the edit file, `roles` maps each Role id to its list of `{ "text", "claims" }` bullets.

## What is fixed

- Role headings (employer and title) and dates come from the bank. You cannot change them here.
- Every Role id stays in `roles`. A role that is not in the edit file loses all its bullets. To show a role as a heading only, give it an empty list.
- You cannot add a role. A missing role is a Role in the bank (`bank-intake` or `bank-claim`).

## Rules for a bullet

- **Wording.** The safest bullet is an approved wording, word for word (`claims[<id>].wordings` in `draft show --json`). A shorter form is fine, but it keeps every hedge (about, prototype, partial, contributed, helped).
- **One role.** A bullet goes under the Role that its Claim links to (`bank show <CLM-id>`, then `links`). Do not move a Claim to another role.
- **Two Claims in one bullet** are fine when the bullet cites both. Results from different Claims can stand side by side. Never join them with a cause ("through", "by", "resulting in") unless one Claim states that link.
- **Verbs.** Start with an active verb. Never use a verb stronger than the Claim's: not "led" or "owned" where it says "built" or "contributed". To change the verb for every CV, use `bank-wording`.
- **Tense.** Present tense for the current role and past tense for the others, or one tense for the whole CV (critique rule R4). A tense change alone is allowed.
- **Length.** A bullet is 1 or 2 printed lines, about 30 words or fewer.
- A fact that no cited Claim states (a tool, number, employer, title or scope word) needs a Claim from the user's own words first (`bank-claim`). Say so and leave it out.

## Rules for a role

- **Number of bullets** (`cv-draft/SELECTION.md` and the critique):
  - up to 9 for the role that has the most must-haves;
  - 3 to 8 for each other recent role, about 5 or 6 when they are relevant;
  - 0 to 3 for older roles, fewer for older and less relevant roles;
  - at most about 4 roles with a heading only. Put an older group of them into "Earlier roles" ([SECTIONS.md](SECTIONS.md)).
- **Order.** The first bullet gives the role's scope or its most relevant work for this job (critique rule R1). Bullets for must-have requirements come first, then the others in order of relevance.
- **Results.** At least 70% of bullets say what was delivered or what changed, not a duty ("responsible for …"). About half carry a number when the Claims have one.
- **Must-haves.** Each must-have that the user has shows in at least one bullet, not only in Skills or the Summary (critique rule W1). Before you remove a bullet, check whether it is the only one for a must-have. If it is, say so.
- **No repeats.** No two bullets tell the same fact. The Summary sums up and does not repeat a bullet.

## Changes

- **Reword a bullet.** Keep its Claim ids. Take the words from the Claim's wordings. When the user's words go beyond them, say what they add and leave that part out, or use `bank-claim`. The user's own rewording on a sent CV can later come back as a `cv-learn` proposal for every CV.
- **Remove or reorder** bullets: always allowed. Check the must-have rule above.
- **Add a bullet.** Take a Claim of this role from `unused` in the review, or from `claims` in `draft show --json`. Cite it and use one of its wordings. A Claim that the draft may not cite: [CLAIMS.md](CLAIMS.md).
- **Merge two bullets** into one that cites both Claims. Keep the hedges of each.
- **Split a bullet** into two, each with only the Claims it uses.

## Common requests

| The user says | You do |
| --- | --- |
| "This role is too long" | Remove the bullets least relevant to this job. Keep the must-have bullets and stay inside the number above. |
| "Put X first" | Move the bullet up. If X is a side area for this job, say so in one line. |
| "Add the Y project" | Find a Claim of this role that states Y and add its wording. If there is none, use `bank-claim`. |
| "Make it stronger" | Use the Claim's strongest approved wording with a number. Never a stronger verb or a scope word that the Claim does not give. |
| "Shorten the old roles" | Cut them to 0 to 3 bullets. Offer "Earlier roles" for the oldest ones ([SECTIONS.md](SECTIONS.md)). |
