# I5. Move readers behind the shared interface

[Implementation plan](../bank-v3-implementation.md) · Previous: [Private evidence pilot](private-evidence-pilot.md) · Next: [I6. Preserve CV selection, verification and history](i6-cv-workflow.md)

| Area | Work and acceptance test |
| --- | --- |
| Core setup and public guard | Update `data-init.ts`, the shared path resolver and `public-guard.ts`. Preserve existing protections and include Person contact/name fields and embedded employer/customer names. Test both formats and unreadable banks. Never silently lose protection at activation. |
| Evidence Bank and home | Replace direct v2 assumptions in `apps/evidence-bank` and `home/src/server/summary.ts`. Browse named links, reverse links, field provenance and effective disclosure. Route edits through the same confirmation logic. Test stale updates and incoming links. |
| Gap Checker | Update `services/gap-checker/src/bank.ts`, Fit persistence and the UI to accept context-field and Claim citations. Test role dates, multi-role context and a changed requirement under the same ID. Keep old Fits readable. |
| Applications | Update interview prep to use the shared reader and correct audience. Keep saved packs, tracker rows and sent files unchanged. Verify that a new pack can explain a decision without exposing unrelated private details. |
| Other consumers | Check Self Education, scripts, skills and generated schema readers for indirect dependencies on Claim IDs or Gap shapes. Verify existing workflows against both formats. Keep bank parsing out of rendering code. |

**Done when** every supported entry point selects the same bank generation, unsupported writers fail clearly, and switching a synthetic root between versions cannot mix cached records.

**I5 verification** · [Application guide](../bank-v3-readers.md) · [Integration tests](../../../services/gap-checker/test/v3.test.tsx)

- [x] Select the bank from the data root, initialise either format and block the public guard on invalid configured banks.
- [x] Browse records, follow links and inspect provenance. Preview corrections and deletions through I3.
- [x] Check jobs with field and Claim citations, preserve attribution and invalidate stale results.
- [x] Separate private preparation from public answers. Request individual permissions for one use.
- [x] Exercise v2 and v3, reject incompatible writes, preserve earlier files and check independent operation.

Fits and Gaps are disposable. I6 owns durable CV evidence. I7 must compare guard coverage and verify the release before any live switch.
