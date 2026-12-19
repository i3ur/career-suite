# I7. Rehearse and release

[Implementation plan](../bank-v3-implementation.md) · Previous: [I6. Preserve CV selection, verification and history](i6-cv-workflow.md) · Next: [I8. Clean up after migration](i8-clean-up.md)

- [ ] Run the full migration and rollback drill on synthetic data. Compare representative CV, interview and Skill queries against expected answers. Verify both private reasoning and public output.
- [ ] Run `npm run schemas` for schema changes and `npm run check` after code changes. Run `npm run cv:review-eval` for Judge or code-check changes and the affected Gap Checker or critique evaluations when relevant. Review prompt changes under the repository's hash-test rules.
- [ ] Update the glossary, README, agent instructions and CLI help for the shipped behaviour. Document the compatibility window and recovery procedure. Keep historical readers available through the rollback window.
- [ ] Publish the rehearsal results and outstanding blockers privately. Change the active bank only through the reviewed migration procedure.

**Out of scope** for this release are building a brag book or digital twin, rewriting past Applications, and automatic commits or pushes.
