# I6. Preserve CV selection, verification and history

[Implementation plan](../bank-v3-implementation.md) · Previous: [I5. Move readers behind the shared interface](i5-readers.md) · Next: [I7. Rehearse and release](i7-rehearse-and-release.md)

- [x] Store reusable Wordings, target tags and their existing approval evidence with the CV application. Show proposed v3 citations for batch approval and hold ambiguous or unsupported replacements. Changes to support or wording require review.
- [x] Support agent selection under [ADR 0001](../../adr/0001-agent-picks-job-cv-lines.md), Fit selection, generic Setups, explicit additions, Summary evidence and relocation. The initial agent selection uses approved Wordings. Generic Setups match the intended target. Unfinished v2 Drafts stay out of the v3 working set.
- [x] Pass permitted evidence to the Summary writer, editor and Judge. Review citations, factual headline and descriptor content, dates, attribution, quantities and disclosure. Use one-time permissions for each model call or CV output. Preserve CV approval and route reusable Learn proposals to the CV app.
- [x] Bind Reviews and approvals to exact content and support. Keep the approved render input, private evidence record and digest with the Revision. Check matching Git inputs before recording a commit. Save PDF and DOCX on first export and verify file digests at mark sent. Keep historical reads independent of the current bank and Fit.

**Done when** an agent-selected job Draft and a generic Setup both work end to end. A changed supporting fact blocks stale reuse, an unrelated addition leaves an existing Review intact, and a historical sent CV remains byte-identical. Use synthetic approvals only in automated tests.

**Synthetic verification.** The [workflow tests](../../../apps/cv/test/v3-workflow.test.ts) exercise format switching, permissions, Wording extraction, approvals, Learn, stale evidence and historical file integrity. The [rehearsal commands](../../../apps/cv/README.md#isolated-migration-and-verification) run the models and real renderer in independent temporary roots. I7 owns the full activation and rollback rehearsal, guard comparison and any live switch. I8 owns compatibility cleanup.

## Reusable CV permissions

The CV app stores recipient-specific grants separately from one-time decisions. See [the CLI workflow](../../../apps/cv/README.md#reusable-cv-permissions). The bank still returns `requires-permission` for restricted fields.

- [x] Keep reusable permission in the CV app. Carry forward verified v2 `public_cv` permission only for equivalent facts. Hold ambiguous mappings for review. Keep Wording and Revision approvals separate.
- [x] Bind permission to the bank, exact citation including the field, confirmed content hash and permitted audience and purpose. Check the current bank request on each use. A matching grant covers local CV preparation and CV output for the authorised recipients. Use the actual operation to identify CV output. Never infer it from a purpose string.
- [x] Honour revocation and changed facts or policies immediately. A denied field stays blocked. Keep one-time decisions separate. Model calls, other apps and other outputs receive no permission from a CV grant.
- [x] Verify on synthetic data that repeated CVs need no new disclosure prompt for covered facts. Test a sibling field, changed evidence, revocation, an unrelated edit and a model call labelled “CV”. Check that the normal CV approval step still runs.

## Facts and their use

- [x] Keep the bank free of application names. The CV app holds back restricted facts, contact details on generic CVs, and Wordings that do not fit the target. See [the rules](../../../apps/cv/README.md#where-a-fact-may-appear).
- [x] Keep a Wording approval when only the disclosure of its facts changes.
- [ ] Replace the output names in the private candidate (“CV use only”, “Job applications only”, “Interviews only”) after the owner confirms each batch.

## I6 review follow-up

The local implementation addresses the findings below. The original findings remain here for comparison. Updated tests cover both formats, exact Wordings, import validation, reusable permissions, stale locks, concurrent exports, damaged history and Project placement. V2 keeps its default Setup fallback. Agent previews omit values from related evidence. The full evidence remains local.

The private rehearsal used the staged inventory. Reconcile it with the separate consumer handoff and any later mapping corrections before release. No live switch or private Wording approvals are part of this work.

## I6 review findings

An independent review on 2026-12-18 used synthetic data only. `npm run check` passed: 646 Vitest and 8 Python tests. Seven targeted tests reproduced six findings and cleared one case. The other six findings come from code inspection. All findings are in the CV app. The bank code under `packages/core/src/bank-v3` had no findings.

**Review and Judge**

- [x] **1. Blocker, reproduced.** The Judge skips every line that is an exact approved Wording (`modelLines` in `apps/cv/src/v3/draft.ts`). Wording approval runs no Judge. An approved Wording that claimed implementation for evidence of review and advice passed Review as clean with no model call. Judge each Wording at approval, or keep judging exact Wordings whose facts have attribution or limitations. This reopens the attribution check in the third I6 item.

**Wording approval and migration**

- [x] **2. Blocker, reproduced.** `wordingBatch` in `apps/cv/src/v3/material.ts` approves extracted Wordings marked "Review split or competing replacements" as one Wording that cites every candidate. It also stores a client-supplied `original` without a check against the v2 archive, and drops `approvalVerified`. Refuse pending states until the user chooses one candidate. Verify the original approval and bind it to the preview token. This reopens the first I6 item.

**Draft selection and Setups**

- [x] **4. Medium, reproduced.** `build` in `apps/cv/src/v3/draft.ts` silently drops Wordings with an ambiguous Role, an unavailable Project name or no Project. A Setup whose only Wording had an ambiguous Role gave a Draft with no bullets and no issue. Block the Draft or show a pending placement.
- [x] **6. Medium-low, reproduced.** The rule that the first agent selection uses approved Wordings applies only while the Draft has no bullets. A second save accepts new text. Track which lines come from Wordings, or document the rule as an agent instruction only.
- [x] **12b. Low, inspection.** A Draft replace without `revision` skips the stale-Draft check. v2 behaves the same.

**Export, history and mark sent**

- [x] **3. Medium, reproduced.** The `cv-export` skill runs `cv export <JOB-id> --json` without `--revision`. On v3 this fails with "The Draft changed". Default to the current Revision, or update the skill and the error message.
- [x] **9. Low, inspection.** If the copy to the application folder fails after the export archive is saved, a retry returns the saved export and never copies the files (`exportV3` in `apps/cv/src/v3/history.ts`).
- [x] **10. Low, inspection.** One damaged `approved.json`, `export.json` or `sent.json` stops the Draft view and the full history list for that target. Mark only that Revision as damaged.

**Switching between v2 and v3**

- [x] **5. Medium, inspection.** `markSent` and `exportedFile` choose the store from the active bank only. After a switch to v3, a v2 Revision that was exported but not marked sent cannot be marked sent or downloaded. Choose the store that holds the exported Revision. Include this case in the I7 rehearsal.
- [x] **11. Low, inspection.** v2 job Drafts no longer take the headline and descriptor of the default Setup, and `defaultSetup` is unused. Confirm that this v2 change is intended.
- [x] **12a. Low, inspection.** v2 and v3 Revision numbers overlap. In a shared application folder, v2 mark sent can overwrite a v3 `_rN` PDF with the same N.

**Learn**

- [x] **8. Low, inspection.** An accepted Learn proposal for a project line gets no `project`, so drafts cannot place it (`apps/cv/src/v3/learn.ts`).

**Storage**

- [x] **7. Medium-low, reproduced.** A lock file left after a crash blocks all later writes to that CV file with a 409 error (`write` in `apps/cv/src/v3/store.ts`). Add stale-lock recovery.

**Open question for I7.** The agent commands `cv wording preview` and `cv version show` print full evidence, including private fields of related records. The bank CLI allows the same private inspection. Confirm that this is acceptable.

**Original test gaps.** Add tests for an overclaiming imported or Learn-accepted Wording, a v2 export that is marked sent after the switch, a leftover lock, concurrent exports and Learn on project lines.
