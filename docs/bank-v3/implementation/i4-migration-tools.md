# I4. Build the migration tools

[Implementation plan](../bank-v3-implementation.md) · Previous: [I3. Confirm and maintain records](i3-confirm-and-maintain.md) · Next: [Private evidence pilot](private-evidence-pilot.md)

- [x] Implement the operations and artifacts in the [migration plan](../bank-v3-migration.md) through the bank CLI and shared readers. Keep the existing legacy conversion command separate.
- [x] Support read-only inventory, deterministic preview, reviewed decisions, staged materialisation, verification, activation and restore. Verify the input digest before every write. Bind each review decision to the candidate content it covers.
- [x] Test one-to-many splits, many-to-one reconciliation, unmatched imported evidence, changed restrictions, duplicate runs, partial review and rollback. Use a disposable synthetic bank. Keep consumer files outside the migration.

**Done when** the tools account for every bank input and reference, detect drift and produce the same staged output from the same reviewed plan. No preview, validation or application startup changes the live bank.

**Complete for isolated rehearsals.** [CLI procedure](../bank-v3-migration.md#run-an-isolated-rehearsal) · [Synthetic tests](../../../packages/core/test/migration.test.ts). The bank, attached evidence and independent review queue work without v2 or the migration journal. Existing CV material stays in the original archive for I6. I5 and I6 own consumer references. I7 owns the live switch and release gates.
