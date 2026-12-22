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

All records require `id`, `kind`, `disclosure`, `confirmed_at` and `confirmation_hash`. IDs use the uppercase kind followed by hyphen-separated uppercase letter or digit groups. Person uses `PERSON`. Optional shared fields are `when`, `valid_from` and `valid_until`. Every record except Source also requires nonempty `sources` and `confirmed_sources`.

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

### Paths, evidence and disclosure

Use stable local keys for Person contacts, languages, education, credentials, profiles and Skill usage. Keys start with a lowercase ASCII letter and continue with lowercase letters, digits, underscores or hyphens. Join keys and fields with dots. For example, `v3.fieldValue(person, "education.dispatch_course.issuer")` returns the issuer. Use `body` for Markdown. List positions cannot be cited.

Use `public`, `private` or a map with `default` and optional `fields` overrides. A restricted policy requires nonblank `instructions` even on a field. They give the reason the detail is sensitive, never the name of an application. The default covers the body. Split assertions that need different permissions. Optional `field_sources` maps paths to subsets of `sources`.

### Confirmation

The v1 algorithm uses the following steps.

1. Parse YAML and normalise Markdown CRLF and CR to LF. Strip only outer newline characters. Preserve other spacing and list order.
2. Exclude `confirmed_at`, `confirmation_hash`, `sources` and `field_sources`. Include `confirmed_sources` and optional `confirmed_field_sources` on non-Sources. These capture the evidence at confirmation. Sort each baseline ID list as a set. A Source has no evidence fields.
3. Recursively sort map keys in `{ frontmatter, body }` using JavaScript string order. Encode compact `JSON.stringify` output as UTF-8. Store `v1:` followed by the 64 lowercase hexadecimal digits of SHA-256.
4. Verify the digest and require every baseline link to remain present at its original scope. Confirmed field links must be subsets of confirmed record links. A new field override must retain the nearest confirmed ancestor’s Sources or, absent an ancestor, the confirmed record Sources. Extra support may be added or undone. Removing or replacing original evidence requires fresh confirmation.

The hash detects content changes. It cannot establish user consent. The fixture stamps below are synthetic. Documentation placeholders such as `EXAMPLE-ONLY` fail validation.

### Whole-bank checks

The [Bank API](bank-v3.md#bank-api) checks cross-record identity, target existence and kinds, field paths, time ordering, context conflicts and effective disclosure. The nearest applicable field policy and field Source list take precedence over record defaults. The bank verifies Source links structurally. The person confirms what they support. See [confirmation and batch writes](bank-v3.md#confirm-and-maintain-records). Consumers retain exact Revision inputs under the [history rule](bank-v3.md#file-contract-decisions).

## Examples

Each example is a separate file. The examples share one fictional interview. The interview itself is private. The person separately confirmed which details can be shared.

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
disclosure: private
confirmed_at: 2026-01-15
confirmation_hash: v1:e1466355fa720ec2726b4db046c1feed06a8390276900e47fc7a41bc469815d3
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:c7503557d83e246fd0c342fe34155e15dd21ea5c66aad15d4c9c4aed673a9a3b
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:4591be65801c4510fb37b5fa8a02abce0550ac6e93ee577ed0b281370532dc7f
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
disclosure:
  default: public
  fields:
    customer: private
confirmed_at: 2026-01-15
confirmation_hash: v1:8971862927912799bf850bd065195db09bd7b29098bd17f4688948c3f531adef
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:cef9b79d467e9d4212546cc0c341885cfc2920888d9c46d2b5757be3c3ea301d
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:6756c98d0668adf9e6f88241ae83604365b24504001dc4ed832cf2eeea1bf731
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:3b3f7737a7a0eee72c616dad2cf57da6a8ddc43080eaf98202b3a7ccb9e562c8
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:89ed62801fc7e3631b9c162348ac1cb8364d8c965b516bd67733fbecf9aa303f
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:d8c0621c2c7c49ef8975546db2e905ccca57ea4b20c1438da4e5c5161ffcbca6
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:8ece45c4cc15a7ca568e9389d8d7d4222359a20e92892379e7d6f483a8bb04c1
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:3f5c32e9c674e1240e9f14dca19c2b0d9b2dd2034cb6786015677f3adcc342ef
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
disclosure:
  default: restricted
  instructions: The customer is confidential. Leave out its name.
confirmed_at: 2026-01-15
confirmation_hash: v1:f9314ab6dd2cdbadb5bed07a8a719390146cec09d51c596d0839e80ab8bcc1f9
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
disclosure: public
confirmed_at: 2026-01-15
confirmation_hash: v1:c2042cee37805f55b0de56d211cf4c13f81575c062be302e089c5042e6af3d6b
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
disclosure: private
confirmed_at: 2026-01-15
confirmation_hash: v1:7cdc5602e9089af7ba7d4ff0186c3eaa0d824310cf5534c13662521a32f16b76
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
Keep the customer name private and share the results only in anonymous job interviews.
```

## Expected answers

- **Who employed the reviewer?** Follow Contribution → Project → Engagement → Role. The employer was Acme. The customer name remains private.
- **Who implemented request keys?** The customer did. The reviewer advised. No implementation credit follows from the Outcome link.
- **Can the public CV include the figures?** Only with a one-time user exception. An anonymous interview also needs explicit permission for that use. Preserve the caveat about simultaneous changes.
- **Where was the Skill used?** Combine the workshop entry with the incoming Contribution reference. Return each once and leave proficiency to the consumer.
