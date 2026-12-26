# Role bullets and Skills lines

Rules for changing a bullet (`roles.<ROLE-id>`) or a Skills line (`skills`) in the edit file. How many lines each section takes is in [SELECTION.md](../cv-draft/SELECTION.md), step 4.

In `draft show <JOB-id> --json`, `availableWordings` has each approved text with all its citations (`claims`), and `claims[<citation>].text` has the fact behind a citation.

## Is the bullet new?

This matters in a draft with `selection: "agent"`. There, `draft save` compares citations, not text:

- **Reworded**: the bullet has exactly the citations of one old bullet in the same role. It saves with any text.
- **New**: every other bullet. That is a merge that joins citations, each extra line of a split, and a bullet that gains or loses a citation. It must be an approved Wording, word for word, with all its `claims`.

For a new bullet, first look for a fitting text in `availableWordings`. If there is none, write one and get the user's approval with `bank-wording`, then save. Without that, the save fails with `status: 409` and "New experience selections use approved Wordings".

In other drafts a new bullet needs no Wording, only citations the draft may use.

## Bullets

- **Remove.** In a job's CV, first find the must-haves that the bullet shows: in `cv job <JOB-id> --json`, the `fit.rows` with `need: "must"` where a `claims[].id` is one of the bullet's citations. If no other bullet cites evidence from such a row, name that must-have and ask before you remove the bullet. The save and the code check do not warn about this.
- **Merge.** Cite the facts of both bullets and keep the limits of both (about, prototype, contributed, helped). Put the results side by side. Use a cause word ("through", "by", "resulting in") only when one cited fact states that cause.
- **Split.** Give each line only the citations for the facts it states, with their limits.
- **Make stronger.** Take the approved Wording of the same fact with the clearest result or number. The verb and scope stay those of the fact: "built" stays "built". If there is no such Wording, say so and offer to write one with `bank-wording`.
- **Put first.** The first bullet gives the role's scope or its most relevant work for this job. If the user wants a side area first, do it and say so in one line.

## Skills

A Skills line is an approved Wording. For each change below, first look for a Wording with `section: "skills"` that already says the new line. If there is none, change the text and tell the user that the line is not an approved Wording: the save accepts it, and only the review's judge checks it. A text for later CVs too goes through `bank-wording`.

- **Move an item.** Its citation goes with it. The old line keeps that citation only while another item there needs it. The save does not notice a missing citation.
- **Remove a level**, such as "(working)". The level is a limit, so the item and its level leave together. Offer that, or keep both.
- **Add an item.** It needs a fact that names it; a posting that asks for it is not enough. If the job asks for the item, also look for a role bullet that shows it, and offer one if there is none.
- **Results, numbers and team sizes** go in a role bullet.

Done when every changed line cites exactly the facts it states, and every must-have that a bullet showed before still has one, or the user agreed to drop it.
