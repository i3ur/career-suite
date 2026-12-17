# Bank v2 to v3 migration plan

**Proposed procedure.** [Design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md) · [Implementation milestones](bank-v3-implementation.md)

Keep v2 active until a complete v3 candidate passes verification and the person approves the switch. Build the candidate in a separate private location. Preserve the original bank and every historical citation. Opening an application never triggers conversion.

The operations below describe tooling to build in I4. They are not current CLI commands. Run the entire procedure on synthetic fixtures before using personal data. Use the bank CLI for bank changes and the owning application CLI for consumer changes.

## 1. Inventory the starting point

**Prerequisites** — The v2 reader and strict checker work. I4 supports a read-only inventory. No live conversion is authorised by a design decision.

1. Resolve the data root with `npm run --silent data-root`. Verify the selected bank and format. Run `npm run bank -- check --strict`. Investigate errors before using the baseline. Record existing warnings separately.
2. Inventory the bank settings, all entity kinds, original source files, review material and unrecognised files. Include untracked data. Capture relative paths, content digests and the data commit where it describes the actual input. Do not rely on Git alone for a backup.
3. Identify typed inbound references in current Setups, explicitly selected Drafts and Fits, Skills, positioning and learning records. Distinguish references from IDs mentioned in prose. Treat unclassified consumer records as historical until selected for reuse.
4. Record a read-only baseline of protected history, including saved jobs, Fits, Gaps, Reviews, approved Revisions, exports, interview packs, sent files and tracker data. Store counts and digests for comparison. No bulk rewriting or backfill.
5. Keep reports, snapshots, Sources, mappings and proposed text in private storage outside the active bank and public repository. Exclude credentials and unrelated data from migration artifacts.

**Exit check** — Every input belongs to a known class or an explicit unresolved list. Compare the live files before and after inventory. They must be identical.

## 2. Produce a repeatable preview

Create one versioned migration manifest for the input snapshot. Record the source format, tool and mapping versions, input digest, target format and the digest of each planned operation. Repeating a preview against identical inputs must preserve proposed IDs and ordering.

For each old record or independently meaningful field, track its source ID or path, digest, proposed destinations, handling decision, reason, evidence, disclosure and incoming references. Include any unresolved question. Assign a stable ID to each proposal. Keep review status in the manifest, outside the bank.

| Old material | Proposed destination | Review carefully |
| --- | --- | --- |
| Role, title, dates and location Claims | Role fields with supporting Sources | Contract title versus duties. Resolve disagreements and open-ended dates. |
| Identity, contact, education, language and profile Claims | Stable Person fields or embedded entries | Preserve credentials and native-language background. Exclude self-rated proficiency. Keep restricted contacts restricted. |
| Project, product description and customer context | Product, Project or Engagement, with embedded organisation details | Separate customer assignments from customer products. Personal Projects can have no Role. |
| Experience Claims | Problem, Objective, Responsibility, Decision, Contribution or Outcome | Split different actors, disclosure rules and independent facts. Preserve joint causes, bounds, intent and unknown results. |
| Reported totals | Aggregate Claim with links to known examples | Never reconstruct a total from an incomplete list. Preserve the scope and original qualifiers. |
| Skill Claims and Project stacks | Skill, aliases, knowledge, usage, limitations and incoming references | Verify personal usage separately from a team stack. Remove proficiency labels from active knowledge. |
| Principles, goals, opinions and lessons | Perspective with subtype or Objective | Keep original dates and distinguish historical positions from corrected mistakes. |
| Situation and time-sensitive details | Person, dated Role fields, Objective or Perspective as appropriate | Compare against existing records. Ask about stale or contradictory information. |
| Note, Story, source token and original document | Source with original account or verified locator | Preserve source identity and restrictions. Separate generated presentation from first-person evidence. Flag missing originals. |
| Question, Log, pending review and operational settings | Private review queue, audit archive or explicit configuration mapping | Keep unresolved proposals out of confirmed records. Account for settings without a v3 equivalent. |
| Application Claims, Wordings, target tags and old approval evidence | CV or application-owned records, with references to supporting facts | Extract any reusable factual content separately. Keep the exact approved text and its original scope. |
| Derived tenure, summaries, personal feedback and unsupported ratings | Explicit exclusion or application-owned history | Record the reason. Preserve underlying dated experience. Do not recreate excluded feedback as a Perspective. |

Mappings may be one-to-one, one-to-many or many-to-one. Preserve IDs that remain valid for the same entity. Allocate new descriptive IDs when the kind or identity changes. Never reuse an old ID for a different assertion.

### Example of a split

| Old input | Proposed target | Effect on current consumers |
| --- | --- | --- |
| A review Claim mentions advice, customer implementation and a measured result | One consultant Contribution, one customer Contribution and one Outcome | A line about advice needs only the first. A line about results may need all three and audience checks. |
| A separate title Claim repeats a Role field | The Role's title field | Preserve both Sources. A consumer citing the title can use the field directly. |
| An old Skill Claim combines use and an expert label | Skill plus links to the relevant work | Keep the demonstrated work. An old Wording containing the rating needs review before reuse. |

Do not choose the first successor automatically. Show what each active reference would mean after conversion. Store explicit choices for ambiguous replacements. Keep historical references attached to their original versions.

## 3. Review a small pilot

Use one end-to-end slice before expanding to the whole bank. Include a Person entry, a Role, an Engagement, a Product, a Project, a Skill, a mixed-actor Claim, a restricted detail, Sources and one reusable CV Wording. Add an aggregate with incomplete examples and a Perspective that evolved.

1. Present the old facts beside the proposed Statements, field values, links, actor, involvement, Sources and disclosure. Ask short factual questions about gaps. Avoid asking the person to edit YAML.
2. Separate public and protected details. Preserve the narrowest known audience while reviewing. A v2 `public_cv` permission may be specific to CVs. Do not broaden it to every consumer automatically. Carry `application_only` and `interview_only` into restricted rules with their original conditions. Keep private details private. Hold unknown permissions for review.
3. Obtain explicit confirmation for the exact proposed records. Record which content was confirmed. A v2 approval stamp covers its original Statement and Wordings only. It cannot confirm new v3 records. Review Wording reuse and any changed CV separately.
4. Materialise confirmed records only in the isolated candidate. Keep declined, unresolved and stale proposals outside it. A decline cannot silently delete the original fact. Record whether to revise, explicitly exclude or preserve it in the private archive.
5. Test public CV selection, an anonymous interview answer and a Skill lookup. Compare the answers with the original account. Resolve discrepancies in the conversion rules before repeating the preview.

**Exit check** — Every pilot fact has an explained disposition. The reviewer can trace an answer to a Source and reproduce the old citation. Repeating the pilot creates no duplicates. Changed input invalidates affected decisions.

## 4. Expand and reconcile

Process the rest in small batches. Start with Sources and Person, then Roles, Products, Engagements, Projects and Skills. Add Claims and their relationships, then application-owned content. Allocate IDs before resolving references so file order never changes the result. Validate each complete dependency group together.

- Reuse previously confirmed decisions only when the exact proposal, evidence and relevant context still match. Resume interrupted runs from the manifest.
- Stage proposed mappings for current consumers through their own tools. Preserve the original Setup or Draft and show a diff before any replacement. Start a new Revision for new work. Leave the Fit that supplied old citations intact.
- Preserve old Wordings, approval scope and decision history. Hold uncertain reuse for review. No automatic CV approval, learning acceptance or sent status.
- Check every input against a final disposition of migrated, merged, split, moved to a consumer, archived or explicitly excluded. Count original inputs separately from generated records. An equal number of Claims is neither required nor sufficient.

**Exit check** — Zero unclassified inputs, unresolved active references, unconfirmed candidate records or unexplained omissions. All exclusions and ambiguous mappings have recorded decisions. The live v2 bank remains unchanged.

## 5. Verify the complete candidate

Use the same checks in rehearsal and before activation. Keep a private pass/fail report with the input and candidate digests.

| Gate | Required result |
| --- | --- |
| Structure | Strict v3 validation passes. Exactly one Person, valid stamps, resolvable fields and Sources, correct reference kinds, no contradictory context or supersession cycles. |
| Meaning | Compare representative answers and every high-risk split with the source account. Preserve actor, bounds, time, uncertainty, limitations and joint attribution. |
| Disclosure | Test public, application, interview and internal use. No protected values leak through prose, combined facts, links or IDs. Verify the public-repository guard on synthetic v2 and v3 roots. |
| Consumer compatibility | Browse and edit a disposable copy. Run Fit, generic and agent-selected Drafts, Summary, Review and interview prep. Test approval and export with synthetic fixtures only. Verify historical files still open. |
| Preservation | Compare protected history against baseline. Explain any independent user edits and refresh the baseline before proceeding. No migration-induced changes. |
| Recovery | Simulate failure before and during activation, repeat an interrupted run, and restore the old bank and associated consumer state. Verify digests and run the old strict checker. |

Do not switch if any gate fails. Return to the smallest affected review batch.

## 6. Activate with an explicit decision

**Prerequisites** — I7 passed. Present the counts, reviewed exclusions, active-reference changes, remaining limitations and restore location. Obtain the person's approval for this specific switch.

1. Pause bank and affected consumer writes. Recheck all input and candidate digests under the write lock. Stop on drift. Rebuild and review the affected changes before trying again.
2. Make and verify a restorable private copy of v2 and every consumer file the switch will change. Include uncommitted inputs and referenced originals. Keep the backup outside any location that active readers scan.
3. Use a single versioned selection for the bank and corresponding consumer mappings. Prepare it fully before publishing. Journal the previous selection and recovery point. If a reader cannot select the same generation, abort before enabling writes.
4. Reopen using the normal data-root resolver, invalidate cached indexes and verify the selected format. Repeat strict checks, private guard checks, representative read-only queries and protected-history comparisons.
5. Resume writes only after the checks pass. Record the active generation and verification result. Keep v2 read-only through the rollback window. Commit or push only on separate instruction.

## 7. Roll back or close

**Before activation**, leave the live selection alone. Quarantine the failed candidate and preserve the manifest for diagnosis.

**After activation**, pause writers on a broken citation, disclosure failure, changed historical file, unreadable consumer or failed integrity check. Save the v3 state and any new work separately. Restore the previous bank selection and matching consumer mappings together. Restore only affected files from the verified backup if needed. Rebuild indexes, run v2 strict validation and compare protected files before resuming. Never overwrite new user work or replay it automatically into v2.

**Close after a successful switch.** Verify that every active consumer uses v3. Preserve the exact historical inputs needed for citation lookup in private, independently readable snapshots. Test historical access with the old bank offline. Resolve any missing inputs before closing the rollback window. Record the recovery commit and backup location, then proceed to [I8 cleanup](bank-v3-implementation.md#i8-clean-up-after-migration).

Keep the mapping, approvals, backups and verification report private. Reconcile post-switch edits with the person before retrying a failed switch. Removing private backups requires a separate decision.
