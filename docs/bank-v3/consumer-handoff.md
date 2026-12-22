# Bank v3 handoff for I5 and I6

> **Old snapshot.** This page describes the state before 22 December 2026. The CV workflow is built, and [ADR 0002](../adr/0002-bank-stores-facts-not-use.md) removed permissions, grants and `disclosure`. Follow the steps in the ADR instead.

**Resume here after the user authorizes app work.** Start with the two I6 Wording blockers below. Keep the live bank untouched and rollout paused.

## Status at the handoff

- **I1–I4.** Bank v3 is frozen and pushed through `8c53a09`. The user approved the private migration proposal. The detached candidate passed isolated verification. Activation and rollback on copies restored v2 exactly. V2 remains active.
- **I5.** Shared readers, bank selection, public guard, Evidence Bank browsing and edits, Gap Checker citations and interview preparation are committed. Synthetic checks passed. Verify consumer behavior again after I6 changes.
- **I6.** At the time of review, the local worktree contained Wording extraction, Draft selection, Summary, Review, approval, export, Revision history and Learn. The implementation and detailed findings were uncommitted. The last review was read-only. It did not rerun app tests or fix the findings.
- **I7–I8.** Release verification, live activation and cleanup remain pending. The isolated bank drill did not cover consumer recovery.

## Before editing

1. Read the [repository instructions](../../AGENTS.md), [CV instructions](../../apps/cv/AGENTS.md) and the nearest instructions for each area you change.
2. Inspect `git status -sb`, staged and unstaged diffs, and untracked files. Preserve unrelated work. A clean checkout of `8c53a09` lacks the local I6 implementation and review notes.
3. Read the [implementation plan](bank-v3-implementation.md), [migration plan](bank-v3-migration.md), [I5 checklist](implementation/i5-readers.md) and [I6 plan](implementation/i6-cv-workflow.md). The local copy of the I6 plan includes an additional “I6 review findings” section. Check those findings against the current code.

## First task when authorized

Use synthetic fixtures and a fresh temporary `CAREER_DATA` root. Add regression cases to the local CV workflow tests in `apps/cv/test/v3-workflow.test.ts` before fixing each blocker.

### 1. Check factual support for approved Wordings

In `apps/cv/src/v3/draft.ts`, `modelLines` skips exact approved Wordings. Approval alone can therefore let a line claiming implementation pass Review when the evidence supports only review or advice.

Cover manually approved, imported and Learn-accepted Wordings. Verify that an overclaim cannot pass unchecked, that an accurate line still works and that changed support invalidates prior checks.

### 2. Require explicit resolution of ambiguous imports

In `apps/cv/src/v3/material.ts`, extraction flags competing replacements, but `wordingBatch` can accept all candidates together. It also trusts client-supplied original evidence and loses the approval verification result.

Keep unresolved imports pending. Verify original text and approval against the v2 archive during import. Bind the verified evidence and selected citations to the preview. Test ambiguous mappings, altered originals, stale previews and a valid resolved import. Preserve historical evidence without requiring the archive for ordinary CV use.

## Remaining work in order

1. Implement reusable CV permissions in the CV app. Carry forward verified CV-only grants for equivalent facts. Check the exact field, confirmed content, audience, purpose and current policy. Avoid repeat prompts for covered use. Revocation or changed support must take effect immediately. Never extend the grant to model calls, other apps or wider disclosure. Keep Wording and Revision approvals separate.
2. Resolve the other 11 findings. Prioritize silently omitted Draft lines, cross-version access to exports and Revision filename collisions. Cover stale saves, selection, export retries, damaged history, Setup defaults, Project placement in Learn and stale locks. Review private evidence printed by agent commands before I7.
3. Rehearse the private consumer import on isolated copies. Review the 19 multi-record mappings against each Wording. Preserve original approvals, targeting tags, presentation preferences and calculation rules. Keep the handoff data and reports outside the public repository.
4. Verify I5 and I6 together. Exercise both formats, disclosure boundaries, historical downloads and marking a previously exported v2 Revision as sent after a switch. Check that old files remain byte-identical.
5. Report results and remaining risks. Leave guard coverage comparison, consumer recovery and the release decision for [I7](implementation/i7-rehearse-and-release.md).

## Boundaries

Keep the bank schema frozen and app-agnostic. Use synthetic approvals only in automated tests. Run `npm run check` after code changes and the relevant evaluations for Judge, prompt or Gap Checker changes. Keep private evidence out of commits. Obtain explicit authorization before committing, pushing or activating v3.
