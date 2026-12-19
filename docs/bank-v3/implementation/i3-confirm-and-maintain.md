# I3. Confirm and maintain records

[Implementation plan](../bank-v3-implementation.md) · Previous: [I2. Resolve and cite knowledge](i2-resolve-and-cite.md) · Next: [I4. Build the migration tools](i4-migration-tools.md)

- [x] Extend the bank CLI with version-aware show, check, stats and formatting. Separate structural errors from optional questions about missing numbers, responsibility or scope. A read or audit must never rewrite data.
- [x] Keep collection proposals outside the confirmed bank. Preview facts, Sources, attribution, disclosure, links and affected citations together. Bind user confirmation to that exact preview and source revision. Only the CLI writes stamps. Refuse stale input and hand-supplied approval fields.
- [x] Stage related records together, validate the resulting bank and publish as a unit. Test interruption, concurrent edits and recovery. Reject dangling references and report downstream effects before destructive changes.
- [x] Update bank intake and Claim skills in `packages/core/skills/`. Keep CV Wording changes in the CV workflow. Ask about concrete missing facts, preserve genuine uncertainty and keep unanswered proposals outside the bank.

**Complete.** [Synthetic CLI tests](../../../packages/core/test/bank-v3-maintain.test.ts) cover first intake, adding a Source and Contribution together, declining without writes, stale previews, corrections, deletions, competing CLI writers, nested bank rejection, read-only directories, permission preservation, short writes and interrupted staging, cleanup and recovery. A failed batch restores the original bytes. Invalid confirmations block reads. See [confirmation and recovery](../bank-v3.md#confirm-and-maintain-records). Impact reports cover the bank. Consumer-specific checks remain with their applications.
