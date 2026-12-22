# Bank v3 data schemas and examples

The [design](bank-v3.md) defines the domain. The [Zod schemas](../../packages/core/src/bank-v3/schemas.ts) define the I1 file contract and TypeScript types. [Generated JSON Schemas](../../packages/core/schemas-v3) describe the input structure. Use the core validator for the remaining checks. The bank CLI supports both versions. Applications still use v2.

## File conventions

Select the format in `bank.md`. This is the entire v3 settings file.

```markdown
---
format: evidence-bank/3
---
```

Use `readVersionedBank(bankDir)` from `@career/core` to dispatch by that file. Omit the argument to use the shared data folder resolver. The result has `format` and `bank`. The new path rejects missing, unsupported and mixed formats. The existing v2 entry point remains available. The v3 reader requires one `person.md` and checks each other Markdown file against its kind folder and ID. See the [synthetic bank](../../packages/core/test/fixtures/sample-bank-v3).

- Each record is `{ frontmatter, body }`. Use a YAML map between two lines containing only `---`. Read scalars as strings with the failsafe schema. Duplicate keys, aliases and unknown fields are invalid.
- Use `v3.Entity<"role">` for one kind or `v3.Entity` for their union. `v3.parseEntityFile` and `v3.validate` check a single record including its confirmation. `v3.serializeEntity` returns canonical text for a valid stamped record. Use CLI preview and apply for all record changes. The public API has no single-record writer.
- Fixed fields follow Zod declaration order. Free-form map keys sort lexically. Use LF, block lists, no line folding, a blank line before a nonempty body and a final newline. The writer discards YAML comments and presentation choices. It preserves Markdown indentation, hard breaks, inner blank lines and code blocks.
- Text fields require non-whitespace content. Dates use YYYY, YYYY-MM or YYYY-MM-DD. A period is a date or a map with `from` and optional `to`, which also accepts `present`. Confirmation dates require a full date.

## Schemas

All records require `id`, `kind`, `confirmed_at` and `confirmation_hash`. IDs use the uppercase kind followed by hyphen-separated uppercase letter or digit groups. Person uses `PERSON`. Optional shared fields are `when`, `valid_from` and `valid_until`. Every record except Source also requires nonempty `sources` and `confirmed_sources`.

| Kind | Required beyond shared fields | Optional details |
| --- | --- | --- |
| Person | name | contacts, residence, citizenship, languages, education, credentials, profiles |
| Role | employer, title, when | location |
| Product | name | organisation |
| Engagement | body describing scope | name, customer, role, products |
| Project | name | roles, products, engagements |
| Skill | name | aliases, knowledge, limitations, usage |
| Source | type, title and either body or locator | conversation, personal_account, document or external_reference as type |
| Problem | Statement | related_problems |
| Objective | Statement | addresses |
| Responsibility | Statement, attribution | objectives |
| Decision | Statement, attribution | addresses, supports, rationale and alternatives in Markdown |
| Contribution | Statement, attribution | addresses, supports, implements |
| Outcome | Statement, attribution | related_contributions, related_decisions |
| Perspective | Statement, type | informed_by Claims. Type is principle, opinion, preference or lesson |

A Claim's first paragraph is its Statement. Claims may include `skills` and `examples`. An aggregate may cite two example Engagements while reporting nine audits. Preserve the reported total, bounds and causal qualifications in prose. Claims and Skill usage can name Role, Engagement, Product and Project context. Use either the singular reference or its plural list for each kind. Reference lists are nonempty and unique.

Attribution requires an actor and a nonempty list of distinct involvement values. Use `[none]` for confirmed absence and `[unknown]` for missing information. Neither can be combined with another value. See [attribution](bank-v3.md#attribution-and-precision).

### Paths and evidence

Use stable local keys for Person contacts, languages, education, credentials, profiles and Skill usage. Keys start with a lowercase ASCII letter and continue with lowercase letters, digits, underscores or hyphens. Join keys and fields with dots. For example, `v3.fieldValue(person, "education.dispatch_course.issuer")` returns the issuer. Use `body` for Markdown. List positions cannot be cited.

Optional `field_sources` maps paths to subsets of `sources`.

### Confirmation

The v1 algorithm uses the following steps.

1. Parse YAML and normalise Markdown CRLF and CR to LF. Strip only outer newline characters. Preserve other spacing and list order.
2. Exclude `confirmed_at`, `confirmation_hash`, `sources` and `field_sources`. Include `confirmed_sources` and optional `confirmed_field_sources` on non-Sources. These capture the evidence at confirmation. Sort each baseline ID list as a set. A Source has no evidence fields.
3. Recursively sort map keys in `{ frontmatter, body }` using JavaScript string order. Encode compact `JSON.stringify` output as UTF-8. Store `v1:` followed by the 64 lowercase hexadecimal digits of SHA-256.
4. Verify the digest and require every baseline link to remain present at its original scope. Confirmed field links must be subsets of confirmed record links. A new field override must retain the nearest confirmed ancestor’s Sources or, absent an ancestor, the confirmed record Sources. Extra support may be added or undone. Removing or replacing original evidence requires fresh confirmation.

The hash detects content changes. It cannot establish user consent. The fixture stamps below are synthetic. Documentation placeholders such as `EXAMPLE-ONLY` fail validation.

### Whole-bank checks

The [Bank API](bank-v3.md#bank-api) checks cross-record identity, target existence and kinds, field paths, time ordering, and context conflicts. The nearest applicable field Source list takes precedence over record defaults. The bank verifies Source links structurally. The person confirms what they support. See [confirmation and batch writes](bank-v3.md#confirm-and-maintain-records). Consumers retain exact Revision inputs under the [history rule](bank-v3.md#file-contract-decisions).

## Examples

Each example is a separate file. The examples share one fictional interview.

### Person

`bank/person.md`

```markdown
---
id: PERSON
kind: person
name: Alex Example
languages:
  english:
    name: English
    background: Native language
education:
  dispatch_course:
    course: Routing systems
    issuer: Example Academy
sources:
  - SOURCE-DISPATCH-INTERVIEW
field_sources:
  education.dispatch_course:
    - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:90c5bd2d7849967f71e67634930a14ae22a7c7c16d639e688137dd7d1c4431aa
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_field_sources:
  education.dispatch_course:
    - SOURCE-DISPATCH-INTERVIEW
---
```

### Role

`bank/roles/ROLE-ACME-2024.md`

```markdown
---
id: ROLE-ACME-2024
kind: role
when:
  from: 2024-01
  to: 2025-12
employer: Acme
title: Software Consultant
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:52d0cfede7435a1ba79a4d9eda117bbb656a4e419a5cf3278d6c1b8ee20310b1
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---
```

### Product

`bank/products/PRODUCT-PARCEL-QUEUE.md`

```markdown
---
id: PRODUCT-PARCEL-QUEUE
kind: product
name: Parcel Queue
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:cf09a294399c80cfa81cd6417d648afa591fdf1a3e47cc03e4ec84855b1dca46
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

A service that dispatches parcels to carriers.
```

### Engagement

`bank/engagements/ENGAGEMENT-DISPATCH.md`

```markdown
---
id: ENGAGEMENT-DISPATCH
kind: engagement
when: 2025-03
customer: Example Parcel Co
role: ROLE-ACME-2024
products:
  - PRODUCT-PARCEL-QUEUE
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:8c86f2958f1673ce5772366d5aaa981c5429bf2d5b46abb36c2d18e63d3c4b52
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

Review a parcel dispatch service and recommend changes to its retry policy.
```

### Project

`bank/projects/PROJECT-RETRY-AUDIT.md`

```markdown
---
id: PROJECT-RETRY-AUDIT
kind: project
name: Retry audit
engagements:
  - ENGAGEMENT-DISPATCH
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:ba18d9d3568ac6d00db52d68d60f22782ad535fe2c463590b66948870be5c20e
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

Investigate duplicate dispatches and propose a fix.
```

### Skill

`bank/skills/SKILL-DISTRIBUTED-SYSTEMS.md`

```markdown
---
id: SKILL-DISTRIBUTED-SYSTEMS
kind: skill
name: Distributed systems
knowledge: How retry policies affect duplicate deliveries.
limitations: I did not operate the customer's production service.
usage:
  workshops:
    role: ROLE-ACME-2024
    description: Ran internal workshops on retry policies.
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:f2f4b085443a4725b66fea5c4d77f6c538d472a2454b2144b51420fdabaa0dff
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---
```

### Problem

`bank/claims/problems/PROBLEM-DUPLICATES.md`

```markdown
---
id: PROBLEM-DUPLICATES
kind: problem
project: PROJECT-RETRY-AUDIT
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:3387b140e43757e823db8ce35944767f07d1bd29b99132fa3487f05ff01e7dd5
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

The service sometimes dispatched a parcel twice after a timeout.
```

### Objective

`bank/claims/objectives/OBJECTIVE-REDUCE-DUPLICATES.md`

```markdown
---
id: OBJECTIVE-REDUCE-DUPLICATES
kind: objective
project: PROJECT-RETRY-AUDIT
addresses:
  - PROBLEM-DUPLICATES
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:5687fd9caebb83c94e9b67fed0a428dd2b714ec25ae1397982de934760ce742f
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

The customer wanted to reduce duplicate dispatches without losing valid requests.
```

### Responsibility

`bank/claims/responsibilities/RESPONSIBILITY-AUDIT.md`

```markdown
---
id: RESPONSIBILITY-AUDIT
kind: responsibility
project: PROJECT-RETRY-AUDIT
attribution:
  actor: self
  involvement:
    - owned
objectives:
  - OBJECTIVE-REDUCE-DUPLICATES
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:41db2025a0177cff936524cb02246adb2d64d4ded376e3fbb0c25d03e874b18e
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

I owned the technical review and the delivery of recommendations.
```

### Decision

`bank/claims/decisions/DECISION-REQUEST-KEY.md`

```markdown
---
id: DECISION-REQUEST-KEY
kind: decision
project: PROJECT-RETRY-AUDIT
attribution:
  actor: customer
  involvement:
    - advised
addresses:
  - PROBLEM-DUPLICATES
supports:
  - OBJECTIVE-REDUCE-DUPLICATES
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:58ac893ef427ed0dbb519f1cad06a34da3a55fa0244dea642f97622c6e1735f3
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

The customer decided to reuse the same request key on every retry.

## Rationale

A delayed response could hide a successful dispatch. The key let the service recognise a repeated request.
```

### Contribution

`bank/claims/contributions/CONTRIBUTION-RETRY-REVIEW.md`

```markdown
---
id: CONTRIBUTION-RETRY-REVIEW
kind: contribution
project: PROJECT-RETRY-AUDIT
skills:
  - SKILL-DISTRIBUTED-SYSTEMS
attribution:
  actor: self
  involvement:
    - reviewed
    - advised
addresses:
  - PROBLEM-DUPLICATES
supports:
  - OBJECTIVE-REDUCE-DUPLICATES
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:cc4ed528f2f75b7e7ef39fce94bdef44297546eabb59853a178e020c2edb703b
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

I reviewed duplicate dispatches and recommended a unique key for each request.
```

### Outcome

`bank/claims/outcomes/OUTCOME-DUPLICATE-DISPATCHES.md`

```markdown
---
id: OUTCOME-DUPLICATE-DISPATCHES
kind: outcome
project: PROJECT-RETRY-AUDIT
attribution:
  actor: customer
  involvement:
    - advised
related_contributions:
  - CONTRIBUTION-RETRY-REVIEW
related_decisions:
  - DECISION-REQUEST-KEY
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:c3be071c8a5961a5e82524b8d2c7cf1b29ec336f8cee92033931a7c353ae4314
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

The customer added request keys and changed its retry schedule.
Duplicate dispatches fell from 18 to 3 per week over the next month.
The effect of each change was never measured separately.
```

### Perspective

`bank/claims/perspectives/PERSPECTIVE-RETRY-LESSON.md`

```markdown
---
id: PERSPECTIVE-RETRY-LESSON
kind: perspective
valid_from: 2025-03
type: lesson
informed_by:
  - PROBLEM-DUPLICATES
  - DECISION-REQUEST-KEY
sources:
  - SOURCE-DISPATCH-INTERVIEW
confirmed_at: 2026-01-15
confirmation_hash: v1:a67c03c2a03167789f1304b535efeedc961f473dbf3766f304f2f1e2b9dbba08
confirmed_sources:
  - SOURCE-DISPATCH-INTERVIEW
---

I learned to check what happens when a successful request loses its response before recommending a retry policy.
```

### Source

`bank/sources/SOURCE-DISPATCH-INTERVIEW.md`

```markdown
---
id: SOURCE-DISPATCH-INTERVIEW
kind: source
type: conversation
title: Dispatch review interview
when: 2026-01-15
confirmed_at: 2026-01-15
confirmation_hash: v1:da5b9845b4402b61cdd543e4605a05ae5c9e9f97dee971f5f636216bc8a2f53d
---

I'm Alex Example. English is my native language. I studied routing systems at Example Academy.
I was a Software Consultant at Acme from January 2024 through December 2025.
I ran internal workshops on distributed systems and how retries can cause duplicate deliveries.

In March 2025 I owned a retry audit and its recommendations for Example Parcel Co.
Their Parcel Queue service sometimes sent a parcel to a carrier twice after a timeout.
They wanted fewer duplicates without dropping valid requests.
I recommended a unique key per request. The customer decided to reuse it on retries
so they could spot duplicates even if a successful response was lost.
That taught me to check for lost responses before recommending a retry policy.

I didn't operate their service. They added keys and changed the retry schedule.
Over the next month duplicates went from 18 to 3 per week. We didn't isolate each change's effect.
```

## Expected answers

- **Who employed the reviewer?** Follow Contribution → Project → Engagement → Role. The employer was Acme.
- **Who implemented request keys?** The customer did. The reviewer advised. No implementation credit follows from the Outcome link.
- **Who gets credit for the figures?** The customer made both changes. The reviewer advised. Preserve the caveat about simultaneous changes.
- **Where was the Skill used?** Combine the workshop entry with the incoming Contribution reference. Return each once and leave proficiency to the consumer.
