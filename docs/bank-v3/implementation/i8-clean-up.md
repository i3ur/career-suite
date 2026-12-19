# I8. Clean up after migration

[Implementation plan](../bank-v3-implementation.md) · Previous: [I7. Rehearse and release](i7-rehearse-and-release.md)

Start after the [migration closes](../bank-v3-migration.md#7-roll-back-or-close). Verify that all active consumers run on v3 and that historical citations resolve from preserved records or snapshots without loading an older bank. Keep private backups and Git history intact.

- [ ] Remove all earlier bank implementations, readers, writers, converters, compatibility adapters, format dispatch, fallback paths and feature flags. Remove one-time migration commands and setup options. Use one bank API for all applications. Keep validation that rejects unsupported input.
- [ ] Trace entry points from the CLI, UI, services, scripts and package exports. Remove dead code, unused dependencies, stale configuration and generated artifacts across the repository. Regenerate the current schemas.
- [ ] Delete obsolete fixtures, snapshots, test helpers and tests for retired behaviour. Consolidate duplicate tests. Move unique checks for still-supported behaviour to v3 fixtures before deleting their old coverage. Retain regression tests for historical access, confirmation, disclosure and the public guard.
- [ ] Remove references to earlier bank versions from paths, symbols, package scripts, CLI help, prompts, skills, agent instructions and documentation. Replace completed rollout and migration plans, including this checklist, with current operating guidance. Git retains the implementation history.
- [ ] Search tracked file names and contents for earlier format identifiers, version aliases, legacy imports and migration commands. Inspect matches for bank relevance. Check generated output and CLI help too. Run `npm run schemas` twice to verify stable output, then `npm run check` and any affected evaluations.

**Done when** the current checkout contains no earlier bank implementation or references, no unused migration machinery and no obsolete tests. Verify fresh setup, intake, search, Fit, CV creation and interview prep using only v3. Open historical artifacts and verify their citations and file digests with every older bank directory unavailable.
