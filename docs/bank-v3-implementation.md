# Bank v3 implementation plan

**I1–I5 complete for synthetic use.** [Design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md) · [Migration plan](bank-v3-migration.md)

Build a bank that can answer a job interview from confirmed records. Prove it with a synthetic example before touching personal data. Keep v2 working through I7 and the migration rollback window. I8 leaves v3 as the only supported bank format.

## Delivery order

| Milestone | Unblocks | Exit check |
| --- | --- | --- |
| I1. File contract | All other work | Read and round-trip all 14 record kinds |
| I2. References and disclosure | Consumer queries | Answer the same question for two audiences |
| I3. Confirmation and writes | Confirmed v3 test bank | No unconfirmed or partial writes |
| I4. Migration tooling | Private preview and review | Rehearse a complete reversible conversion |
| I5. Readers and applications | Side-by-side comparison | All readers support the selected format |
| I6. CV workflow | End-to-end pilot | Produce and verify a synthetic CV Revision |
| I7. Release rehearsal | Live switch | Pass the migration gates and restore v2 in a drill |
| I8. Clean up after migration | Single-format maintenance | Only v3 remains and all supported workflows pass |

After I2, application work can begin against fixtures while the write path is built. I4 and I5 can proceed independently after I3. I6 needs I5. I7 needs both I4 and I6. The [migration plan](bank-v3-migration.md) defines when any private data may change.

## I1. Establish the file contract

- [x] Record the three agreed decisions in the design and align the schema examples with the fixtures.
- [x] Add a version dispatcher in `packages/core` that reads `bank.md`. Recognise `evidence-bank/2` and `evidence-bank/3`. Reject missing, mixed and unsupported formats on the new path. Keep existing v2 behaviour behind its own entry point.
- [x] Implement the v3 types, field order, parser and canonical writer under `packages/core/src/bank-v3/`. Generate versioned JSON Schemas alongside the existing v2 output. Cover refinements that JSON Schema cannot express in the checker.
- [x] Use the shared data-folder resolver. Keep explicit test roots isolated from runtime data. Add a synthetic bank with one Person and all other kinds, using the parcel example. Compute test stamps through the writer. Reject documentation placeholders in real records.

| Decision | Agreed contract | Verification |
| --- | --- | --- |
| Embedded citations | Address a record by immutable ID and an optional stable field path. Give citable collection entries immutable local keys. Key Skill usage entries too. | Reorder entries without changing the cited fact. A removed key fails resolution. |
| Confirmation hash | Hash canonical semantic content with a versioned algorithm. Sort map keys, normalise line endings and preserve meaningful prose, order and code blocks. Store the confirmed set of evidence links with the stamp. Allow additions only while the original links remain. Require confirmation for removal or replacement. | YAML formatting and added support preserve the stamp. A removed original Source, changed actor or broader disclosure invalidates it. |
| Uncommitted input | Record the data commit only when every cited input matches it. Otherwise retain a private snapshot of the exact inputs and their digest with the consumer Revision. | Consumer test in I6. A dirty or untracked input cannot be attributed to an earlier commit. |

**Complete.** [Contract tests](../packages/core/test/bank-v3.test.ts) cover both versions, mixed banks, the 14 round trips, byte-identical second writes, invalid input diagnostics and confirmation. The [parcel fixture](../packages/core/test/fixtures/sample-bank-v3) uses synthetic stamps. I3 owns user confirmation. I6 owns Revision snapshots.

## I2. Resolve and cite knowledge

- [x] Index IDs, named links, reverse references and field citations. Check target kinds, duplicate IDs, field paths, Source coverage, time intervals, supersession cycles and contradictory context.
- [x] Resolve Role, Product and Engagement through Project links. Distinguish declared multiple relationships from inherited alternatives. Preserve paths and keep totals independent of examples.
- [x] Provide internal queries for records, related experience, Skill usage and cited fields. Return dates as evidence. Resolve validity and supersession with an optional date. Preserve uncertainty and distinguish missing evidence, unknown involvement and confirmed absence.
- [x] Require a specific audience and purpose for disclosure. Apply field overrides and request the user's permission for each restricted use. Keep private details, file paths and internal citations out of external results. Consumers compose and review final prose and combinations of facts.

**Complete.** [Synthetic consumer tests](../packages/core/test/bank-v3-knowledge.test.ts) show the public recommendation and the additional figures after one-time interview permission. Neither answer names the customer or credits the consultant with implementation. Tests cover conflicting Roles, private supporting Sources, a shared team Outcome and incomplete examples. See the [Bank API](bank-v3.md#bank-api). Consumer integration and permission prompts remain in I5 and I6.

## I3. Confirm and maintain records

- [x] Extend the bank CLI with version-aware show, check, stats and formatting. Separate structural errors from optional questions about missing numbers, responsibility or scope. A read or audit must never rewrite data.
- [x] Keep collection proposals outside the confirmed bank. Preview facts, Sources, attribution, disclosure, links and affected citations together. Bind user confirmation to that exact preview and source revision. Only the CLI writes stamps. Refuse stale input and hand-supplied approval fields.
- [x] Stage related records together, validate the resulting bank and publish as a unit. Test interruption, concurrent edits and recovery. Reject dangling references and report downstream effects before destructive changes.
- [x] Update bank intake and Claim skills in `packages/core/skills/`. Keep CV Wording changes in the CV workflow. Ask about concrete missing facts, preserve genuine uncertainty and keep unanswered proposals outside the bank.

**Complete.** [Synthetic CLI tests](../packages/core/test/bank-v3-maintain.test.ts) cover first intake, adding a Source and Contribution together, declining without writes, stale previews, corrections, deletions, competing CLI writers, nested bank rejection, read-only directories, permission preservation, short writes and interrupted staging, cleanup and recovery. A failed batch restores the original bytes. Invalid confirmations block reads. See [confirmation and recovery](bank-v3.md#confirm-and-maintain-records). Impact reports cover the bank. Consumer-specific checks remain with their applications.

## I4. Build the migration tools

- [x] Implement the operations and artifacts in the [migration plan](bank-v3-migration.md) through the bank CLI and shared readers. Keep the existing legacy conversion command separate.
- [x] Support read-only inventory, deterministic preview, reviewed decisions, staged materialisation, verification, activation and restore. Verify the input digest before every write. Bind each review decision to the candidate content it covers.
- [x] Test one-to-many splits, many-to-one reconciliation, unmatched imported evidence, changed restrictions, duplicate runs, partial review and rollback. Use a disposable synthetic bank. Keep consumer files outside the migration.

**Done when** the tools account for every bank input and reference, detect drift and produce the same staged output from the same reviewed plan. No preview, validation or application startup changes the live bank.

**Complete for isolated rehearsals.** [CLI procedure](bank-v3-migration.md#run-an-isolated-rehearsal) · [Synthetic tests](../packages/core/test/migration.test.ts). The bank, attached evidence and independent review queue work without v2 or the migration journal. Existing CV material stays in the original archive for I6. I5 and I6 own consumer references. I7 owns the live switch and release gates.

## I5. Move readers behind the shared interface

| Area | Work and acceptance test |
| --- | --- |
| Core setup and public guard | Update `data-init.ts`, the shared path resolver and `public-guard.ts`. Preserve existing protections and include Person contact/name fields and embedded employer/customer names. Test both formats and unreadable banks. Never silently lose protection at activation. |
| Evidence Bank and home | Replace direct v2 assumptions in `apps/evidence-bank` and `home/src/server/summary.ts`. Browse named links, reverse links, field provenance and effective disclosure. Route edits through the same confirmation logic. Test stale updates and incoming links. |
| Gap Checker | Update `services/gap-checker/src/bank.ts`, Fit persistence and the UI to accept context-field and Claim citations. Test role dates, multi-role context and a changed requirement under the same ID. Keep old Fits readable. |
| Applications | Update interview prep to use the shared reader and correct audience. Keep saved packs, tracker rows and sent files unchanged. Verify that a new pack can explain a decision without exposing unrelated private details. |
| Other consumers | Check Self Education, scripts, skills and generated schema readers for indirect dependencies on Claim IDs or Gap shapes. Verify existing workflows against both formats. Keep bank parsing out of rendering code. |

**Done when** every supported entry point selects the same bank generation, unsupported writers fail clearly, and switching a synthetic root between versions cannot mix cached records.

**I5 verification** · [Application guide](bank-v3-readers.md) · [Integration tests](../services/gap-checker/test/v3.test.tsx)

- [x] Select the bank from the data root, initialise either format and block the public guard on invalid configured banks.
- [x] Browse records, follow links and inspect provenance. Preview corrections and deletions through I3.
- [x] Check jobs with field and Claim citations, preserve attribution and invalidate stale results.
- [x] Separate private preparation from public answers. Request individual permissions for one use.
- [x] Exercise v2 and v3, reject incompatible writes, preserve earlier files and check independent operation.

Fits and Gaps are disposable. I6 owns durable CV evidence. I7 must compare guard coverage and verify the release before any live switch.

## I6. Preserve CV selection, verification and history

- [ ] Store reusable Wordings, target tags and their existing approval evidence with the CV application. Maintain the exact supporting citations. Changes to support or wording require review. A bank confirmation never grants CV approval.
- [ ] Extend the existing citation policy in `apps/cv/src/draft.ts` and `packages/core/src/cv-draft.ts`. Preserve agent selection across the eligible bank, Fit and Setup restrictions, explicit additions, Summary eligibility and relocation rules. Keep [ADR 0001](adr/0001-agent-picks-job-cv-lines.md) in force. Fresh experience bullet composition needs a separate decision.
- [ ] Pass the resolved supporting content to the Summary writer, code checks and Judge. Verify facts, numerical bounds, actor, role dates and disclosure. Preserve CLI and API parity, Review gates, Revision approval, export and sent-file checks. Route learning proposals to the correct owner.
- [ ] For dirty or untracked inputs, test that the Revision retains a private snapshot and digest instead of attributing the inputs to an earlier commit. For new work, bind Fit reuse to the requirements and evidence used. Bind Review and approval to the same Draft content, citations, supporting context and render inputs. Retain the exact approved output. Opening an older record must never rewrite or reapprove it.

**Done when** an agent-selected job Draft and a generic Setup both work end to end. A changed supporting fact blocks stale reuse, an unrelated addition leaves an existing Review intact, and a historical sent CV remains byte-identical. Use synthetic approvals only in automated tests.

## I7. Rehearse and release

- [ ] Run the full migration and rollback drill on synthetic data. Compare representative CV, interview and Skill queries against expected answers. Verify both private reasoning and public output.
- [ ] Run `npm run schemas` for schema changes and `npm run check` after code changes. Run `npm run cv:review-eval` for Judge or code-check changes and the affected Gap Checker or critique evaluations when relevant. Review prompt changes under the repository's hash-test rules.
- [ ] Update the glossary, README, agent instructions and CLI help for the shipped behaviour. Document the compatibility window and recovery procedure. Keep historical readers available through the rollback window.
- [ ] Publish the rehearsal results and outstanding blockers privately. Change the active bank only through the reviewed migration procedure.

**Out of scope** for this release are building a brag book or digital twin, rewriting past Applications, and automatic commits or pushes.

## I8. Clean up after migration

Start after the [migration closes](bank-v3-migration.md#7-roll-back-or-close). Verify that all active consumers run on v3 and that historical citations resolve from preserved records or snapshots without loading an older bank. Keep private backups and Git history intact.

- [ ] Remove all earlier bank implementations, readers, writers, converters, compatibility adapters, format dispatch, fallback paths and feature flags. Remove one-time migration commands and setup options. Use one bank API for all applications. Keep validation that rejects unsupported input.
- [ ] Trace entry points from the CLI, UI, services, scripts and package exports. Remove dead code, unused dependencies, stale configuration and generated artifacts across the repository. Regenerate the current schemas.
- [ ] Delete obsolete fixtures, snapshots, test helpers and tests for retired behaviour. Consolidate duplicate tests. Move unique checks for still-supported behaviour to v3 fixtures before deleting their old coverage. Retain regression tests for historical access, confirmation, disclosure and the public guard.
- [ ] Remove references to earlier bank versions from paths, symbols, package scripts, CLI help, prompts, skills, agent instructions and documentation. Replace completed rollout and migration plans, including this checklist, with current operating guidance. Git retains the implementation history.
- [ ] Search tracked file names and contents for earlier format identifiers, version aliases, legacy imports and migration commands. Inspect matches for bank relevance. Check generated output and CLI help too. Run `npm run schemas` twice to verify stable output, then `npm run check` and any affected evaluations.

**Done when** the current checkout contains no earlier bank implementation or references, no unused migration machinery and no obsolete tests. Verify fresh setup, intake, search, Fit, CV creation and interview prep using only v3. Open historical artifacts and verify their citations and file digests with every older bank directory unavailable.
