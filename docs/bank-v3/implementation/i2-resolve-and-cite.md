# I2. Resolve and cite knowledge

[Implementation plan](../bank-v3-implementation.md) · Previous: [I1. Establish the file contract](i1-file-contract.md) · Next: [I3. Confirm and maintain records](i3-confirm-and-maintain.md)

- [x] Index IDs, named links, reverse references and field citations. Check target kinds, duplicate IDs, field paths, Source coverage, time intervals and contradictory context.
- [x] Resolve Role, Product and Engagement through Project links. Distinguish declared multiple relationships from inherited alternatives. Preserve paths and keep totals independent of examples.
- [x] Provide internal queries for records, related experience, Skill usage and cited fields. Return dates as evidence. Resolve validity with an optional date. Preserve uncertainty and distinguish missing evidence, unknown involvement and confirmed absence.
- [x] Give consumers every current fact without Sources, links and the person's identity. Audience rules and permission requests were built here first and then removed by [ADR 0002](../../adr/0002-bank-stores-facts-not-use.md). Consumers compose and review final prose and combinations of facts.

**Complete.** [Synthetic consumer tests](../../../packages/core/test/bank-v3-knowledge.test.ts) show the recommendation and the figures with their original actors and limits. Tests cover conflicting Roles, a shared team Outcome and incomplete examples. See the [Bank API](../bank-v3.md#bank-api). Consumer integration is in I5 and I6.
