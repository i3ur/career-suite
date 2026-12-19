# I6. Preserve CV selection, verification and history

[Implementation plan](../bank-v3-implementation.md) · Previous: [I5. Move readers behind the shared interface](i5-readers.md) · Next: [I7. Rehearse and release](i7-rehearse-and-release.md)

- [ ] Store reusable Wordings, target tags and their existing approval evidence with the CV application. Maintain the exact supporting citations. Changes to support or wording require review. A bank confirmation never grants CV approval.
- [ ] Extend the existing citation policy in `apps/cv/src/draft.ts` and `packages/core/src/cv-draft.ts`. Preserve agent selection across the eligible bank, Fit and Setup restrictions, explicit additions, Summary eligibility and relocation rules. Keep [ADR 0001](../../adr/0001-agent-picks-job-cv-lines.md) in force. Fresh experience bullet composition needs a separate decision.
- [ ] Pass the resolved supporting content to the Summary writer, code checks and Judge. Verify facts, numerical bounds, actor, role dates and disclosure. Preserve CLI and API parity, Review gates, Revision approval, export and sent-file checks. Route learning proposals to the correct owner.
- [ ] For dirty or untracked inputs, test that the Revision retains a private snapshot and digest instead of attributing the inputs to an earlier commit. For new work, bind Fit reuse to the requirements and evidence used. Bind Review and approval to the same Draft content, citations, supporting context and render inputs. Retain the exact approved output. Opening an older record must never rewrite or reapprove it.

**Done when** an agent-selected job Draft and a generic Setup both work end to end. A changed supporting fact blocks stale reuse, an unrelated addition leaves an existing Review intact, and a historical sent CV remains byte-identical. Use synthetic approvals only in automated tests.

## Reusable CV permissions

**Planned when app work resumes.** The current CV workflow asks each time. The bank stays app-agnostic and continues to return `requires-permission` for restricted facts.

- [ ] Keep reusable permission in the CV app. Carry forward verified v2 `public_cv` permission only for equivalent facts. Hold ambiguous mappings for review. Keep Wording and Revision approvals separate.
- [ ] Bind permission to the bank, exact citation including the field, confirmed content hash and permitted audience and purpose. Check the current bank request on each use. A matching grant covers local CV preparation and CV output for the authorised recipients. Use the actual operation to identify CV output. Never infer it from a purpose string.
- [ ] Honour revocation and changed facts or policies immediately. A denied field stays blocked. Keep one-time decisions separate. Model calls, other apps and other outputs receive no permission from a CV grant.
- [ ] Verify on synthetic data that repeated CVs need no new disclosure prompt for covered facts. Test a sibling field, changed evidence, revocation, an unrelated edit and a model call labelled “CV”. Check that the normal CV approval step still runs.
