# 0002: The bank stores facts, and each app decides what suits its use

Date: 2026-12-22. Status: accepted. All steps are done (see Steps).

## Goal

A fact that does not read well on a CV must not end up on a CV.

## Context

V2 had one `visibility` field for two questions: does this fact suit a CV, and who may see it? The user meant the first. Bank v3 built on the second: `disclosure` values, permission prompts and saved grants. A text field in plain files cannot control access, and the prompts did not help the user make a better CV.

## Decision

- **The bank stores facts and their proof.** It has no public, restricted or private value, and names no app or document.
- **The CV app decides what suits a CV.** A fact is raw material and a Wording is the text that may print. Each Wording fits any CV, job CVs only, or none.
- **Contact details** print on every CV, job or generic. The user can delete the line from a draft.
- **Two fixed rules in code:** Sources (raw notes and documents) are never printed or sent to a model, and the CV app and the Gap Checker never send the person's name or contact details to a model.
- **Access control is out of scope.** If it is needed later, it gets its own design. Real secrets stay out of the bank.

## Steps

One step at a time. The user checks each result before the next step starts.

- [x] 1. Write down the goal, the decision and the steps.
- [x] 2. Look at the 22 records that were fully private, apart from Sources. The user keeps all of them as ordinary facts.
- [x] 3. CV app: prompts, grants and the restricted-fact rules are gone. The Wording choice stays. Contact details print on every CV. The Summary names a Project or Product only when a line of the CV comes from it.
- [x] 4. Other readers: the Gap Checker, the fit check, interview preparation and the Evidence Bank page use every current fact and ask for no permission. A fit saved with permission choices opens as stale.
- [x] 5. Bank v3 format: `disclosure` is gone from the schemas, migration, sample bank and docs, and “public” from the v3 Judge prompt.
- [x] 6. A new private copy of the bank uses the new format. The Wordings that do not suit a CV are marked, and “never done” and “not known” sentences are gone from its facts.
- [x] 7. Make one generic CV and one job CV from that copy, and check them with the user.

The switch from v2 to v3 was a separate decision, made after step 7. The earlier formats and the migration tools are gone from the code.

## Consequences

- This replaced the disclosure sections of the Bank v3 docs. The current code cannot read a v3 bank that still has `disclosure`. Step 6 converts it.
- Every v3 record needs a new confirmation stamp, because the stamp covers `disclosure`. V3 was not live then, so no live data changed.
