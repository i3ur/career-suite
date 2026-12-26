# Implementation plan for Claims and future Applications

> **Written for the earlier bank format, which is gone.** Parts 3 and 4 are now built in: a Fit turns stale when its requirements or the bank change, and approval and export check a digest of what was reviewed. Check the rest against [the current design](bank-v3/bank-v3.md) before you use it.

The goal is to make each Claim easy to verify, catch stale evidence before it reaches a new CV, and preserve the exact Revision the user approves and sends. Deliver the Claim work first. Each phase can ship separately.

## Scope and compatibility

- Review the **current Evidence Bank** as a whole. A Claim stays in scope even when a past Application used it.
- Leave past Applications, tracker rows, saved JDs, Fits, Gaps, Reviews, approved Revisions and sent files untouched. No backfill, bulk formatting, automatic repairs or warnings about historical citations on startup.
- Apply new checks to the inputs selected for a new action. Opening an old record stays read-only. Reusing an old JD for a new Application creates a separate working copy with a new ID. Reuse its posting and Requirements, then compute a fresh Fit. Never overwrite the original files.
- Use explicit new records and references to identify new work. Dates, missing fields and tracker status are unreliable ways to infer which records to migrate.
- Keep Markdown, YAML and the existing tracker format. Use the existing CLIs for writes. The user retains control over Claims, Wordings, approvals and sent status.

## 1. Make Claim quality visible

**First pull request.** Add a read-only `bank audit` command with text and JSON output in `packages/core`. Reuse the Bank v2 reader and strict checker. Do not scan Applications or call a model.

- [ ] Report Claim ID, field, reason, severity and the next action. Sort deterministically. Keep existing strict errors separate from review suggestions.
- [ ] Trace evidence to Notes. List Claims supported only by an import marker, prioritizing those eligible for a CV. Detect cycles in Note supersession and show when a Claim cites an older Note without its replacement. A correction can cover only part of a Note, so never replace references automatically.
- [ ] Check real calendar dates and the order of comparable dates. Flag conflicting Role and Project references for review. Group identical Statements and Wordings for inspection without merging Claims.
- [ ] Show the impact of a proposed Claim change on current Setups and an explicitly selected Draft or Fit. Resolve references by ID. Ignore IDs mentioned in free prose.
- [ ] Test against synthetic fixtures. Compare the data folder before and after the audit to prove there were no writes. Suggestions alone must not fail the existing strict check.

**Done when** the user can see which printable Claims need attention and why, without reviewing any past Application.

## 2. Improve the Claims that future CVs will use

**Second pull request.** Work in `packages/core/src/bank-v2` and the bank CLI. Start with Claims selected for the next JD, then other CV-eligible Claims. Leave private and interview-only Claims for later unless they contain a structural error.

- [ ] Show each candidate with its Statement, approved Wordings, visibility, evidence and linked Role or Project. Ask about missing facts in small batches. Keep imported evidence intact when no better evidence is available.
- [ ] For new Claims, use the existing Claim and Note creation flow. For existing Claims, provide a CLI operation to attach a confirmed Note if needed. Validate both records before writing. Retain the original evidence trail.
- [ ] Preserve stable Claim IDs. For a split or merge, create confirmed successors, preview affected current references and require an explicit choice for each ambiguous replacement. Never redirect historical citations.
- [ ] Keep Statement and Wording approval checks. Require explicit confirmation before broadening visibility. An evidence-only edit must not silently change approved text or create a new approval.
- [ ] Derive a Role from a Project for display when unambiguous. Keep existing explicit links readable. Add a schema field only if an actual relationship cannot be expressed safely.

**Done when** a user can resolve an audit finding through the CLI, repeat the audit and see the result. Tests cover partial corrections, declined changes, stale approval stamps and failed writes.

## 3. Check evidence when preparing a new Application

Work in `packages/core/src/jobs.ts`, `services/gap-checker/src/jobs.ts` and the CV app.

- [ ] Save a fingerprint of the ordered Requirement IDs, texts and importance with each new Fit. Record a digest of the evidence used for each cited Claim. Use canonical inputs shared by writers and readers. Keep dates for display.
- [ ] Mark a Fit stale when the Requirements change, a cited Claim disappears or its relevant evidence changes. Treat missing fingerprints as unverified when reused. Offer a fresh check for the selected JD only. A newly added unrelated Claim should not invalidate every Fit.
- [ ] For new work, read Requirement text and importance from the JD, and verdict, reasoning and citations from the Fit. Preserve user-managed Gap status and discovery date. Update all readers before omitting duplicated fields from new Gap files. Retain the old reader.
- [ ] Respect [ADR 0001](adr/0001-agent-picks-job-cv-lines.md). A stale Fit cannot supply automatic selections until refreshed. Agent selection can still use any eligible Claim. Route eligibility through `sourceClaims` and `draftCitations`, including Setup, Summary and explicitly added Claim rules.

**Done when** editing a Requirement under the same ID, changing its importance or removing a cited Claim is detected. Tests also cover same-day changes, closed Gaps and agent selection outside the Fit.

## 4. Bind Review, approval and export to the same Revision

Work in `apps/cv/src/review.ts`, `lifecycle.ts`, `export.ts` and the shared CV serializers.

- [ ] Compute a digest from the Draft body, citations, render settings held on the Draft and the evidence relevant to Review. Include Role headings and dates. Exclude timestamps and lifecycle metadata. Save the digest with new Reviews and approvals.
- [ ] Recompute before approval and export. If the reviewed inputs changed, require a fresh Review and explicit approval of a new Revision. Preserve the existing code and Judge checks.
- [ ] Render from the approved snapshot. Record the template and file hashes on export. Check the hashes before marking sent. Preserve the original snapshot and files if a check fails.
- [ ] Allow old sent documents to be viewed or downloaded unchanged. Start a new Revision for new work based on an older snapshot without a digest.

**Done when** editing only a citation under the same Revision number prevents export, swapping an exported PDF prevents marking it sent, and unchanged content passes.

## 5. Link future Applications to sent Revisions

Keep `applications/tracker.json` as the source for the dashboard. Avoid a tracker migration.

- [ ] For a new Application, store the exact JD ID and sent CV Revision ID on its new row. Use the existing row ID where unique. Handle repeat applications to the same company and role without replacing an earlier row.
- [ ] Require an explicit row selection and user confirmation when marking sent. Keep `cv_file` as the user-selected file. Verify it against the exported file. Never infer the Application from a folder name.
- [ ] Derive reporting citations and Revision numbers from the linked snapshot for new rows. Retain the legacy reporting path for older rows. Preserve unknown fields and avoid a full tracker rescan during linking.
- [ ] Validate all inputs before writes. Test interrupted operations and retries so a retry cannot duplicate an Application or overwrite a sent file.

**Done when** two Applications for the same role can point to different approved Revisions, with every earlier row unchanged.

## Release checks

Use synthetic fixtures throughout. Include a historical Application with retired Claim IDs, an older Fit and a sent PDF. Run the new workflow beside it. Compare historical files byte for byte and existing rows in the shared tracker by deep equality. Verify that opening history issues no writes. Run `npm run check` after code changes and the CV review evaluation when changing its code checks or Judge. Regenerate schemas if the Bank contract changes.

Defer wholesale field removal, a new storage system, a global retirement registry and cleanup of old records. Revisit these only if a current Claim or new Application needs them.
