# I1. Establish the file contract

[Implementation plan](../bank-v3-implementation.md) · Next: [I2. Resolve and cite knowledge](i2-resolve-and-cite.md)

- [x] Record the three agreed decisions in the design and align the schema examples with the fixtures.
- [x] Add a version dispatcher in `packages/core` that reads `bank.md`. Recognise `evidence-bank/2` and `evidence-bank/3`. Reject missing, mixed and unsupported formats on the new path. Keep existing v2 behaviour behind its own entry point.
- [x] Implement the v3 types, field order, parser and canonical writer under `packages/core/src/bank-v3/`. Generate versioned JSON Schemas alongside the existing v2 output. Cover refinements that JSON Schema cannot express in the checker.
- [x] Use the shared data-folder resolver. Keep explicit test roots isolated from runtime data. Add a synthetic bank with one Person and all other kinds, using the parcel example. Compute test stamps through the writer. Reject documentation placeholders in real records.

| Decision | Agreed contract | Verification |
| --- | --- | --- |
| Embedded citations | Address a record by immutable ID and an optional stable field path. Give citable collection entries immutable local keys. Key Skill usage entries too. | Reorder entries without changing the cited fact. A removed key fails resolution. |
| Confirmation hash | Hash canonical semantic content with a versioned algorithm. Sort map keys, normalise line endings and preserve meaningful prose, order and code blocks. Store the confirmed set of evidence links with the stamp. Allow additions only while the original links remain. Require confirmation for removal or replacement. | YAML formatting and added support preserve the stamp. A removed original Source, changed actor or broader disclosure invalidates it. |
| Uncommitted input | Record the data commit only when every cited input matches it. Otherwise retain a private snapshot of the exact inputs and their digest with the consumer Revision. | Consumer test in I6. A dirty or untracked input cannot be attributed to an earlier commit. |

**Complete.** [Contract tests](../../../packages/core/test/bank-v3.test.ts) cover both versions, mixed banks, the 14 round trips, byte-identical second writes, invalid input diagnostics and confirmation. The [parcel fixture](../../../packages/core/test/fixtures/sample-bank-v3) uses synthetic stamps. I3 owns user confirmation. I6 owns Revision snapshots.
