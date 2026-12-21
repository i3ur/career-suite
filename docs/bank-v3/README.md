# Evidence Bank v3

Start with the worked lesson, then read the design. The other documents are references and plans.

| Document | What it covers |
| --- | --- |
| [Worked lesson](bank-v3-modeling.md) | How to model one real account, step by step, with the sample bank. |
| [Migration guide](bank-v3-migration-guide.md) | A worked migration example, the decisions behind it, and what the rehearsal proved. |
| [Design](bank-v3.md) | The full domain model, the Bank API and the file contract decisions. |
| [Schemas and examples](bank-v3-schemas.md) | Field rules and complete linked example records. |
| [Implementation plan](bank-v3-implementation.md) | Delivery order and status. Each stage has its own file in [implementation/](implementation/). |
| [Migration plan](bank-v3-migration.md) | Review, rehearsal, activation and rollback of the live bank. |
| [Consumer handoff](consumer-handoff.md) | I5 and I6 status, the two CV approval blockers and the order of remaining work. |
| [Application rehearsal guide](bank-v3-readers.md) | How to test the applications against a disposable v3 bank. |

## Implementation stages

1. [I1. Establish the file contract](implementation/i1-file-contract.md)
2. [I2. Resolve and cite knowledge](implementation/i2-resolve-and-cite.md)
3. [I3. Confirm and maintain records](implementation/i3-confirm-and-maintain.md)
4. [I4. Build the migration tools](implementation/i4-migration-tools.md)
5. [Private evidence pilot](implementation/private-evidence-pilot.md)
6. [I5. Move readers behind the shared interface](implementation/i5-readers.md)
7. [I6. Preserve CV selection, verification and history](implementation/i6-cv-workflow.md)
8. [I7. Rehearse and release](implementation/i7-rehearse-and-release.md)
9. [I8. Clean up after migration](implementation/i8-clean-up.md)
