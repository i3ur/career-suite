# Bank v2 to v3 migration plan

**The approved Bank v3 candidate is frozen and detached. V2 remains active. App work and rollout are paused.** [Design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md) · [Implementation milestones](bank-v3-implementation.md)

## Approved private candidate

On 21 December 2026 the user froze the bank after the following checks passed. The counts describe this approved snapshot. Keep the receipt, fingerprints, private evidence, mappings and reports outside the public checkout.

| Completed step | Verified result |
| --- | --- |
| Inventory and reconciliation | All 4,537 inputs from 519 v2 files have a disposition. Repeated isolated runs agreed. No unresolved inputs or unexplained omissions remain. |
| Approval | The private receipt binds 814 decisions to the exact input and proposal. It covers 539 records, 249 archive actions and 26 exclusions. The 211 disclosure reviews are included in those decisions. |
| Staging | The migration builder used the receipt and a fresh v2 copy to create a detached generation. All 539 confirmed records, including 306 private Sources, matched the proposal. All 165 attachments matched byte for byte. The review queue was empty. |
| Disclosure | All retained v2 Claims kept their audience limits. The bank returned no values without permission in 8,708 checks. Reusable grants belong to consumers. |
| Activation and rollback drill | A temporary workspace selected a verified copy of the staged generation and then reselected its original v2 copy. Strict checks passed in both states. All v2 paths, file bytes and permission modes matched the backup and live v2. Repeating restore changed nothing. The staged v3 generation stayed intact. |

The private rehearsal output remains unsigned. The approval receipt is separate, and the staged records carry their confirmations. The drill used a separate rehearsal manifest initialized from verified copies and the approved decisions. It exercised the migration CLI inside that workspace only. No live selection or consumer state changed.

**Copy permissions matter.** The first candidate copy changed 15 directory modes from `0700` to `0755`. The fingerprint check stopped the drill before activation. We restored the original modes on the copy and verified the full tree again. Preserve file and directory modes when copying either bank.

## Remaining work when resumed

- **Evidence limits.** The 113 historical interview labels have no original transcripts. Every retained Claim has support beyond the imported label and archived wording. Keep that limitation visible in the private review.
- **Consumers (I5–I6, paused).** A separate private handoff preserves Wordings, original approval evidence and scope, targeting tags, presentation preferences, calculation rules, interview reflections and review dates. Use the subsequent mapping corrections with that handoff. Review the 19 multi-record mappings against each Wording. Resolve the [I6 review blockers](bank-v3-implementation.md#milestone-status) and carry forward CV-only permission only for equivalent facts. Approval of the bank grants no automatic approval of revised CV text or wider disclosure.
- **Release (I7, pending).** Before relying on the frozen candidate, compare the live input, approval receipt, candidate, attachments and review queue with the verified fingerprints. If anything changed, reconcile affected records and dependencies, renew stale decisions and verify a fresh candidate. Complete the [release gates](#5-verify-the-complete-candidate), including consumer recovery, and obtain [specific live-switch approval](#6-activate-live-with-an-explicit-decision-after-i7).
- **Cleanup (I8, pending).** Keep v2, the private handoff, backups and historical citations available through the rollback window. Follow the [closure checks](#7-roll-back-or-close) before removing compatibility code.

## Private evidence review

Follow the [decisions from the private pilots](implementation/private-evidence-pilot.md). Split Claims when the facts stand on their own. Use existing record and field citations. Keep the proposed v3 records, source mapping and unresolved questions in a private review outside the bank and public checkout. Check proposals with `bank preview` against an explicit isolated bank path.

The original pilot drafts remain unconfirmed. The user approved the full migration proposal separately. The procedures below document the completed bank work and the remaining release gates. Keep rollout paused until the user explicitly resumes it.

## Run an isolated rehearsal

### Unsigned rehearsal of an explicit v2 bank

Use a fresh private temporary directory for each run. The first command makes a checked copy, inventories it and writes a starter plan. Complete the private plan with the operations below. Keep its input version intact. Run the second command against the same source. The tool refuses stale input.

```bash
private=$(mktemp -d)
npm run --silent bank -- migrate rehearse --from "$V2_BANK" --workspace "$private/review"
# Review inventory.json and complete the plan array in review/plan.json.
npm run --silent bank -- migrate rehearse --from "$V2_BANK" --workspace "$private/trial" --plan "$private/review/plan.json"
```

The trial writes an unsigned proposal, attachments, an inventory with destinations, dispositions and a report. A private document Source with `origin: original` preserves one original record as a byte-identical attachment. It supplies provenance, never independent confirmation. Use `origin: consolidated` for a private document that reconciles two Notes linked by a v2 correction. Map both bodies and the original correction link. Identify the account as a synthesis and check the citing Claims independently. The trial refuses new accounts by default. To rehearse additional conversation evidence, list each new Source ID once in the request’s top-level `privateConversations` array alongside `version` and `plan`. Each listed operation uses `origin: new-account`, `inputs: []`, `type: conversation` and `disclosure: private`. Preserve the scope of the user’s answers and distinguish summaries from quotations. Cite the Source on the records it supports. The report lists these IDs separately from v2 coverage. Listing a Source does not confirm it or authorize release.

The trial round-trips the records in memory and checks the graph. It has no selection manifest and cannot activate. An incomplete mapping exits nonzero. Full coverage only means every input has a disposition. Check values, relationships, attribution and access against the originals separately. Keep the entire workspace private.

### Synthetic activation and restore

I4 does not resolve the configured data folder or change application selection. Use a new directory under the system temporary directory. The CLI creates it from the bundled synthetic v2 fixture. Use only synthetic data for this procedure.

```bash
private=$(mktemp -d)
workspace="$private/rehearsal"
migration() { npm run --silent bank -- migrate "$@" --workspace "$workspace"; }
migration init
migration inventory > "$private/inventory.json"
migration preview > "$private/preview.json"
```

The inventory includes a starter `plan`, structural hints, duplicate candidates, typed incoming links, imported tokens, warnings and errors. The preview lists every unresolved input. An agent compares the source accounts, separates independent facts and prepares a private JSON array starting from the inventory plan. No model runs in the CLI. Keep the plan and all output outside the bank and public checkout.

Each operation lists exact inventory keys in `inputs` and gives a `reason`. These examples show individual operations, not a complete plan.

```json
[
  {
    "action": "record",
    "inputs": ["sources/2026-01-15-cv.md#file"],
    "reason": "The original document identifies the person.",
    "fields": {"sources/2026-01-15-cv.md#file": "name"},
    "record": {
      "frontmatter": {
        "id": "PERSON", "kind": "person", "name": "Alex Example",
        "sources": ["SOURCE-DOCUMENT-B7D1CB50CF76D98D"], "disclosure": "private"
      },
      "body": ""
    }
  },
  {
    "action": "queue",
    "inputs": ["SIT-CURRENT#facts.notice"],
    "reason": "The notice period may be stale.",
    "detail": "Was the one-month notice period reported in January 2026 still current at the end of that job?"
  }
]
```

- A `record` uses the I3 unstamped shape. Supply stable descriptive IDs for interpreted records. Keep an existing valid ID for the same identity. The optional `fields` map narrows an input to a field citation. Repeat a key across records for a split or list several inputs for a merge. An ID may appear in only one record operation.
- Sources require `origin`. Use `note` for the original Note body, `attachment` for an original file, `original` for a private copy of a v2 record or `consolidated` for two reconciled Notes. Only the synthetic procedure accepts `new-account` with no old inputs and the exact new account. The CLI derives the relative attachment locator from the bytes and uses a binary extension so original Markdown is never parsed as a v3 record. Never supply approval or confirmation fields.
- Use `queue` with self-contained private `detail` for unresolved knowledge, including optional fields. Use `archive` for settings, completed logs and CV or maintenance metadata. Use `exclude` only after a deliberate decision to drop the input. Archive material is temporary. Extract anything useful before removing v2.
- A replacement plan is complete, not a patch. Review all omissions. A decline leaves an open decision. Revise, queue, archive or explicitly exclude it in the next plan. Review the attribution, disclosure, links, sources and original values for each proposed record. The automated checks cannot establish whether a sentence is true.

```bash
migration preview --plan "$private/plan.json"
# After confirmation of the displayed items, pass their IDs and the overall preview token.
migration confirm PERSON --plan "$private/plan.json" --preview "$token" --confirmed-by-user
migration preview
migration stage
migration verify
migration status
```

Use `decline` in place of `confirm` to record a decline. Pass several proposal IDs for a batch. For any proposed disclosure other than plain private, review the audience and explicitly add `--allow-disclosure-change` to confirmation. This conservative check also covers restricted policies. Each decision binds the operation, relevant original values and transitive dependencies. It records the confirmation date once. Rebuilds use that date. A confirmed Person and complete dependency groups are necessary to stage. Unresolved inputs, declined or stale proposals and missing dependencies block final verification.

`migration diff` shows drift. Check affected files against the previous snapshot, then use `migration refresh --preview "$diff_token" --acknowledge-history` to accept the changed baseline. Missing input keys reopen the affected operations. Revise the plan before confirming again. A new review never changes an earlier manifest in the private history.

```bash
# Only after approval of this specific synthetic switch.
migration activate --preview "$verification_token" --confirmed-by-user
migration status
migration restore
# Review the restore preview, including any new work, then confirm.
migration restore --preview "$restore_token" --confirmed-by-user
migration status
```

The rehearsal root holds the original, separate bank generations and independent private review files. The temporary `migration/` directory holds verified snapshots and a versioned manifest. Its atomic replacement publishes the selection and journals the previous manifest by digest. Only `migration status` selects the rehearsal bank. No application reads this selection. Restore reselects the untouched, strictly checked original after comparing its snapshot. The v3 generation and review file stay intact, including new work. Repeating restore is safe.

After an interruption use `migration recover`, check `migration status` and retry any unpublished step. Recovery refuses a running writer. Incomplete generations remain detached for diagnosis. If input changes, stop and inspect the difference. Never overwrite new work. The CLI provides no live switch or automatic cleanup.

See the [synthetic rehearsal tests](../../packages/core/test/migration.test.ts) for complete plans and failure cases. The sections below distinguish the bank procedure from later release gates.

## 1. Inventory the starting point

**Prerequisites** — The v2 reader and strict checker work. I4 supports a read-only inventory. No live conversion is authorised by a design decision.

1. Use the explicit rehearsal root. Inventory can diagnose an invalid v2 bank. Resolve all strict errors before preview, including missing referenced files. Keep warnings separate.
2. Inventory bank settings, all entity kinds, original source files, review material and unrecognised files. Include untracked data. Capture relative paths, content digests and an exact snapshot. A rehearsal has no data commit.
3. Identify typed references inside the bank. Review imported evidence tokens individually. If an original is missing, use independent evidence, collect a new account, queue the question or explicitly exclude the unsupported fact.
4. Leave all consumer files alone. Past CVs, Revisions, Fits and related application records require no inventory, repair or reconstruction. I5 and I6 own active consumer references.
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
| Application Claims, Wordings, target tags and old approval evidence | Private consumer handoff preserved for I6 | Extract reusable facts separately. Keep the exact approved text and original scope. Verify consumer import before retiring the archive. |
| Derived tenure, summaries, personal feedback and unsupported ratings | Explicit exclusion or application-owned history | Record the reason. Preserve underlying dated experience. Do not recreate excluded feedback as a Perspective. |

Mappings may be one-to-one, one-to-many or many-to-one. Preserve IDs that remain valid for the same entity. Allocate new descriptive IDs when the kind or identity changes. Never reuse an old ID for a different assertion.

### Consolidate corrected Sources

**Implemented and checked in an unsigned rehearsal.** Bank v3 rejects `supersedes` on all record kinds. Keep the v2 reader and inventory able to identify the original links. Correct the same fact under its stable ID and let Git retain earlier versions. Keep accurate historical facts with their dates. Leave generated CVs unchanged. No new `as_of` or `derived_from` fields are planned. Preserve meaningful observation dates in the account without guessing when a fact became valid.

The private review found seven pairs of Notes and ten distinct Claims citing one or both members. Some later Notes correct only one detail or change disclosure alone. Keeping only the latest Note would lose evidence.

- [x] Consolidate each pair into one private Source. Map both original IDs to it in the private migration plan. Distinguish a consolidated account from a verbatim quotation. Keep independent supporting Sources separate.
- [x] Check the full tool and platform lists, durations, employer scope, individual and team responsibilities, limits on ownership, and restrictions on figures. Remove retracted assertions from active knowledge. Preserve the corrected account even where no Claim cites it.
- [x] Review all ten Claims against their original evidence. Redirect citations, remove duplicate links and check unrelated facts supported by the same Note. Keep separate Claims for facts with different disclosure rules.
- [x] Repeat the unsigned rehearsal on a fresh isolated copy. Compare each merged Source and dependent Claim against both Notes. Verify unchanged unrelated records, no dangling citations, no broader disclosure and identical live bank fingerprints before and after. Report discrepancies privately. Keep app work and rollout paused.

### Example of a split

| Old input | Proposed target | Effect on current consumers |
| --- | --- | --- |
| A review Claim mentions advice, customer implementation and a measured result | One consultant Contribution, one customer Contribution and one Outcome | A line about advice needs only the first. A line about results may need all three and audience checks. |
| A separate title Claim repeats a Role field | The Role's title field | Preserve both Sources. A consumer citing the title can use the field directly. |
| An old Skill Claim combines use and an expert label | Skill plus links to the relevant work | Keep the demonstrated work. An old Wording containing the rating needs review before reuse. |

Do not choose the first successor automatically. Map bank references explicitly. I5 and I6 handle choices for active consumers separately.

## 3. Review a small pilot

Use one end-to-end slice before expanding to the whole bank. Include a Person entry, a Role, an Engagement, a Product, a Project, a Skill, a mixed-actor Claim, a restricted detail, Sources and one reusable CV Wording. Add an aggregate with incomplete examples and a Perspective that evolved.

1. Present the old facts beside the proposed Statements, field values, links, actor, involvement, Sources and disclosure. Ask short factual questions about gaps. Avoid asking the person to edit YAML.
2. Separate public and protected details. V2 `visibility` names an output, so it does not carry over. The owner decided on 22 December 2026 that a `public_cv` fact becomes public unless the owner marks it as sensitive. This replaces the earlier rule to keep such facts restricted. Review each `application_only` and `interview_only` fact. Restrict it with a reason when it is sensitive, such as a contact detail. Otherwise make it public and let the [CV app](../../apps/cv/README.md#where-a-fact-may-appear) leave it out. Keep private details private. Hold unknown cases for review.
3. Obtain explicit confirmation for the exact proposed records. Record which content was confirmed. A v2 approval stamp covers its original Statement and Wordings only. It cannot confirm new v3 records. Review Wording reuse and any changed CV separately.
4. Materialise confirmed records only in the isolated candidate. Keep declined, unresolved and stale proposals outside it. A decline cannot silently delete the original fact. Record whether to revise, explicitly exclude or preserve it in the private archive.
5. Test public CV selection, an anonymous interview answer and a Skill lookup. Compare the answers with the original account. Resolve discrepancies in the conversion rules before repeating the preview.

**Exit check** — Every pilot fact has an explained disposition. The reviewer can trace an answer to a Source and reproduce the old citation. Repeating the pilot creates no duplicates. Changed input invalidates affected decisions.

## 4. Expand and reconcile

Process the rest in small batches. Start with Sources and Person, then Roles, Products, Engagements, Projects and Skills. Add Claims and their relationships, then any remaining dispositions. Allocate IDs before resolving references so file order never changes the result. Validate each complete dependency group together.

- Reuse previously confirmed decisions only when the exact proposal, evidence and relevant context still match. Resume interrupted runs from the manifest.
- In I5 and I6, stage proposed mappings for current consumers through their own tools. Preserve the original Setup or Draft and show a diff before any replacement. Start a new Revision for new work. Leave the Fit that supplied old citations intact.
- Preserve old Wordings, approval scope and decision history. Hold uncertain reuse for review. No automatic CV approval, learning acceptance or sent status.
- Check every input against a final disposition of migrated, merged, split, queued, archived or explicitly excluded. Count original inputs separately from generated records. An equal number of Claims is neither required nor sufficient.

**Exit check** — Zero unclassified inputs, unresolved bank references, unconfirmed candidate records or unexplained omissions. All exclusions and ambiguous mappings have recorded decisions. The live v2 bank remains unchanged.

## 5. Verify the complete candidate

The [isolated bank checks](#approved-private-candidate) passed. This table covers the full release, including application behavior, public guard checks, protected history and recovery with consumer state. Those release gates remain open. Keep a private pass/fail report with the input and candidate digests.

| Gate | Required result |
| --- | --- |
| Structure | Strict v3 validation passes. Exactly one Person, valid stamps, resolvable fields and Sources, correct reference kinds, no contradictory context. |
| Meaning | Compare representative answers and every high-risk split with the source account. Preserve actor, bounds, time, uncertainty, limitations and joint attribution. |
| Disclosure | Test public, application, interview and internal use. No protected values leak through prose, combined facts, links or IDs. Verify the public-repository guard on synthetic v2 and v3 roots. |
| Consumer compatibility | Browse and edit a disposable copy. Run Fit, generic and agent-selected Drafts, Summary, Review and interview prep. Test approval and export with synthetic fixtures only. Verify historical files still open. |
| Preservation | Compare protected history against baseline. Explain any independent user edits and refresh the baseline before proceeding. No migration-induced changes. |
| Recovery | Simulate failure before and during activation, repeat an interrupted run, and restore the old bank and associated consumer state. Verify digests and run the old strict checker. |

Do not switch if any gate fails. Return to the smallest affected review batch.

## 6. Activate live with an explicit decision after I7

**Prerequisites** — I7 passed. Present the counts, reviewed exclusions, active-reference changes, remaining limitations and restore location. Obtain the person's approval for this specific switch.

1. Pause bank and affected consumer writes. Recheck all input and candidate digests under the write lock. Stop on drift. Rebuild and review the affected changes before trying again.
2. Make and verify a restorable private copy of v2 and every consumer file the switch will change. Include uncommitted inputs and referenced originals. Keep the backup outside any location that active readers scan.
3. Use a single versioned selection for the bank and corresponding consumer mappings. Prepare it fully before publishing. Journal the previous selection and recovery point. If a reader cannot select the same generation, abort before enabling writes.
4. Reopen using the normal data-root resolver, invalidate cached indexes and verify the selected format. Repeat strict checks, private guard checks, representative read-only queries and protected-history comparisons.
5. Resume writes only after the checks pass. Record the active generation and verification result. Keep v2 read-only through the rollback window. Commit or push only on separate instruction.

## 7. Roll back or close

**Before activation**, leave the live selection alone. Quarantine the failed candidate and preserve the manifest for diagnosis.

**After activation**, pause writers on a broken citation, disclosure failure, changed historical file, unreadable consumer or failed integrity check. Save the v3 state and any new work separately. Restore the previous bank selection and matching consumer mappings together. Restore only affected files from the verified backup if needed. Rebuild indexes, run v2 strict validation and compare protected files before resuming. Never overwrite new user work or replay it automatically into v2.

**Close after a successful switch.** Verify that every active consumer uses v3. Test the v3 bank, its original evidence and the independent review queue with v2 and the migration workspace offline. Complete I6 extraction before retiring the archive. Leave past CV files untouched. Record the recovery commit and backup location, then proceed to [I8 cleanup](implementation/i8-clean-up.md).

Keep the mapping, approvals, backups and verification report private. Reconcile post-switch edits with the person before retrying a failed switch. Removing private backups requires a separate decision.
