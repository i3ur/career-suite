# Bank v3 implementation plan

**Bank v3 is frozen as of 21 December 2026. V2 remains active. App work and rollout are paused.**

[Design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md) · [Migration plan](bank-v3-migration.md)

## Frozen scope

I1–I4 are complete for the bank and isolated migration. The freeze covers the file contract, reference and disclosure rules, confirmation and maintenance operations, migration tooling and the approved private candidate. No bank-only corrections remain open. Keep the candidate detached and unchanged. The [migration record](bank-v3-migration.md#approved-private-candidate) describes the checks that passed and how to handle drift.

Keep the bank app-agnostic. Split Claims when facts stand on their own. Keep Claim and field citations until a concrete case needs finer attribution. Consumers handle reusable permissions, Wording selection and presentation.

## Milestone status

| Milestone | Status | Evidence or remaining work |
| --- | --- | --- |
| I1. File contract | Complete | Read and round-trip all 14 record kinds. |
| I2. References and disclosure | Complete | Verified citations, relationships and field restrictions. |
| I3. Confirmation and writes | Complete | Verified confirmed records and checked writes in isolation. |
| I4. Migration tooling | Complete in isolation | Repeated conversion, verified the staged candidate and restored an exact v2 copy. |
| Private evidence review | Complete | [Pilot decisions](implementation/private-evidence-pilot.md) informed the final approved migration. The original pilot drafts remain unconfirmed. |
| I5. Readers and applications | Paused | Preserve synthetic work. Verify consumers against the selected format when resumed. |
| I6. CV workflow | Paused | Check attribution in approved Wordings, verify original approvals and resolve ambiguous replacements before reuse. Review consumer citations and implement [reusable CV permissions](implementation/i6-cv-workflow.md#reusable-cv-permissions). |
| I7. Release rehearsal | Pending | Complete consumer, history, guard and recovery checks before seeking approval for a live switch. |
| I8. Clean up after migration | Pending | Retire compatibility paths only after migration closes and historical access is verified. |

I1–I6 have been exercised with synthetic data. Preserve existing I5 and I6 work. New app code, UI changes, app tests and evaluations stay paused until the user explicitly resumes that work. Rollout requires a separate decision. Keep v2 working through I7 and the rollback window.

## Stages

Each stage has its own file, in delivery order.

- [I1. Establish the file contract](implementation/i1-file-contract.md)
- [I2. Resolve and cite knowledge](implementation/i2-resolve-and-cite.md)
- [I3. Confirm and maintain records](implementation/i3-confirm-and-maintain.md)
- [I4. Build the migration tools](implementation/i4-migration-tools.md)
- [Private evidence pilot](implementation/private-evidence-pilot.md)
- [I5. Move readers behind the shared interface](implementation/i5-readers.md)
- [I6. Preserve CV selection, verification and history](implementation/i6-cv-workflow.md)
- [I7. Rehearse and release](implementation/i7-rehearse-and-release.md)
- [I8. Clean up after migration](implementation/i8-clean-up.md)
