# I8. Clean up after migration

[Linear project · Bank v3 cleanup (P-CS-5)](https://linear.app/i3ur/project/bank-v3-cleanup-80271cef4a6a) · [Implementation plan](../bank-v3-implementation.md) · [Previous stage · I7](i7-rehearse-and-release.md)

Use one Evidence Bank API for fresh installations and existing data. Keep historical CVs readable without an older bank. The five sections follow the Linear milestones.

## 1. Verify the switch and recovery plan

[Linear issue CS-108](https://linear.app/i3ur/issue/CS-108/verify-bank-v3-recovery-and-historical-cv-access-before-cleanup)

Start I8 after the [migration closes](../bank-v3-migration.md#7-roll-back-or-close). Before removing any tools, verify the closure checks.

- [ ] Confirm the recovery commit and verified backup location are recorded privately. Preserve uncommitted and untracked work, original evidence, mappings, approvals and verification reports.
- [ ] Confirm that I6 extraction of Wordings and Setups is complete. Check that the bank passes strict validation and the review queue works with the old bank and migration workspace offline.
- [ ] Open historical CVs, check their file digests and resolve citations from preserved records or snapshots. Leave sent files unchanged.

## 2. Move every app and fresh setup to v3

[Linear issue CS-110](https://linear.app/i3ur/issue/CS-110/use-bank-v3-for-fresh-setup-and-every-career-suite-app)

- [ ] Make `bank init <DIR>` prepare a v3 data folder by default. Follow the README in an empty folder through first intake and verify the resulting format.
- [ ] Trace the CLI, UI, services, scripts and package exports. Move Home, Evidence Bank, Applications, CV and Gap Checker to the shared API. Include interview preparation, CV review evaluations and the public guard.
- [ ] Move unique checks for supported behaviour to v3 fixtures before retiring old coverage. Keep regression tests for historical access, confirmation, the public guard and rejection of unsupported or mixed input.

## 3. Remove old bank code and migration tools

[Linear issue CS-111](https://linear.app/i3ur/issue/CS-111/retire-earlier-bank-readers-writers-and-migration-tools)

- [ ] Move shared constants, errors and read safeguards out of the old readers. Retire `packages/core/src/bank/`, `bank-v2/` and version dispatch in `bank-format.ts` and `versioned-bank.ts`. Remove obsolete writers, adapters, fallbacks and feature flags.
- [ ] Remove `packages/core/src/migration/`, conversion and rehearsal commands, the setup format option and `apps/cv/scripts/rehearse-v3.ts`. Remove one-time archive extraction from the CV CLI and material handling. Keep historical access working.
- [ ] Remove unused exports, dependencies, configuration and generated artifacts. Check callers outside the core package before deleting shared code.

## 4. Update schemas, tests and documentation

[Linear issue CS-112](https://linear.app/i3ur/issue/CS-112/regenerate-bank-v3-schemas-and-update-tests-and-guidance)

- [ ] Make `packages/core/scripts/write-schemas.ts` generate only current schemas. Retire the old schema files and update paths and schema IDs together.
- [ ] Retire the original and v2 sample banks, obsolete snapshots, helpers and migration tests. Consolidate duplicate tests.
- [ ] Update the README, CLI help, package scripts, prompts, agent instructions and skills, especially `bank-intake`, `bank-claim` and `bank-wording`. Replace completed rollout plans, including this checklist, with operating guidance once verification is complete.
- [ ] Search tracked paths and contents, generated output and CLI help for earlier format identifiers, version aliases, legacy imports and migration commands. Inspect each match for bank relevance.
- [ ] Run `npm run schemas` twice and compare the results. Run `npm run check` and affected evaluations. With older banks and the migration workspace offline, repeat the historical checks and exercise fresh setup, intake, search, Fit, CV creation and interview preparation.

## 5. Clean up the repository and ~/work

[Linear issue CS-109](https://linear.app/i3ur/issue/CS-109/review-and-clean-up-repository-artifacts-and-work)

- [ ] Check ignored files, logs, Python caches, old virtual environments and build output. Identify symlinks to live data before cleanup. Check each worktree for local changes and each branch for unique commits.
- [ ] Compare old data folders and rehearsal copies by file content. Review unique files, local evaluations and unmerged work in the standalone Gap Checker before retiring it. Keep unrelated projects untouched.
- [ ] Record privately what was removed, archived or kept. Preserve Git history and private backups. Deleting any backup requires a separate decision.

**Done when** all supported workflows pass using v3 alone, historical files and citations still verify, and the checkout contains no earlier bank implementation, obsolete references, migration tools or retired tests. Every local cleanup candidate has a recorded outcome.
