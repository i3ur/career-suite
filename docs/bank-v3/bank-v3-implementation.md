# Bank v3 implementation plan

**[Model decisions from two private evidence pilots](implementation/private-evidence-pilot.md) are recorded. App work and rollout are paused.** I1–I5 have been exercised with synthetic data. [Design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md) · [Migration plan](bank-v3-migration.md)

Build a bank that can answer a job interview from confirmed records. Use the private pilots to check how real evidence fits the model before resuming the app rollout. Keep v2 working through I7 and the migration rollback window. I8 leaves v3 as the only supported bank format.

## Delivery order

| Milestone | Unblocks | Exit check |
| --- | --- | --- |
| I1. File contract | All other work | Read and round-trip all 14 record kinds |
| I2. References and disclosure | Consumer queries | Answer the same question for two audiences |
| I3. Confirmation and writes | Confirmed v3 test bank | No unconfirmed or partial writes |
| I4. Migration tooling | Synthetic rehearsal | Rehearse a complete reversible conversion |
| Private evidence pilots | Review of the model on real evidence | Decisions recorded on splitting Claims and deferring finer citations |
| I5. Readers and applications | Side-by-side comparison | All readers support the selected format. Further work is paused. |
| I6. CV workflow | CV compatibility | Produce and verify a synthetic CV Revision. Further work is paused. |
| I7. Release rehearsal | Live switch | Pass the migration gates and restore v2 in a drill |
| I8. Clean up after migration | Single-format maintenance | Only v3 remains and all supported workflows pass |

Preserve the existing I5 and I6 work. New app code, UI changes, app tests and app evaluations stay paused until the user explicitly resumes that work. I7 and I8 remain pending. The [migration plan](bank-v3-migration.md) governs any later live switch.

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
