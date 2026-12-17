# Bank v3 data schemas and examples

Companion to the [Evidence Bank v3 design](bank-v3.md). This is a proposed file format. The current CLI reads Bank v2.

The [schemas](#schemas) use Zod 4. Read the JavaScript blocks in order. The [examples](#examples) form a single synthetic bank. Start at the [Outcome](#outcome) and follow its references to see who did the work, what they intended and what can be disclosed.

## File conventions

Each Markdown file starts with YAML front matter. Parse it as an object, then pass `{ frontmatter, body }` to `schemas[frontmatter.kind]`. The body is the text after the closing delimiter. Its first paragraph is the Statement for a Claim. A Decision can add Markdown sections for rationale and alternatives. A Source preserves the original account in its body or references an original artifact.

- Fields are required unless marked `.optional()`. Omit unknown optional fields. Text must contain a non-space character. Dates are strings. Quote them to avoid YAML date conversion.
- Single references use singular names. For context spanning several records, use the plural instead. Omit redundant context that resolves unambiguously.
- Every sample hash is a **placeholder**. Real stamps come from the bank CLI after confirmation. The schemas check the presence of the stamp. Verifying its value requires the future canonicalisation rules.
- Proposed conventions include stable local keys for Person entries, field paths for disclosure and provenance, and explicit `unknown` attribution. These details are open for review.

## Schemas

### Shared values and record envelope

```js
import { z } from "zod";

const text = z.string().regex(/\S/);
const date = z.iso.date();
const partial = z.union([date, z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/)]);
const period = z.union([partial, z.strictObject({
  from: partial, to: z.union([partial, z.literal("present")]).optional()
})]);
const id = z.string().regex(/^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$/);
const ref = kind => id.refine(value => value.startsWith(kind.toUpperCase() + "-"));
const list = item => z.array(item).min(1);
const refs = kind => list(ref(kind)).refine(xs => new Set(xs).size === xs.length);
const path = z.string().regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$/);

const simple = z.enum(["public", "private"]);
const restricted = z.strictObject({
  default: z.literal("restricted"), instructions: text
});
const fieldRule = z.union([simple, restricted]);
const fields = z.record(path, fieldRule).optional();
const disclosure = z.union([
  simple,
  z.strictObject({ default: simple, fields }),
  restricted.extend({ fields })
]);

const common = {
  disclosure,
  confirmed_at: date,
  confirmation_hash: text,
  when: period.optional(),
  valid_from: partial.optional(),
  valid_until: partial.optional()
};

const schemas = {};
function define(kind, properties, body = z.string()) {
  const evidence = kind === "source" ? {} : {
    sources: refs("source"),
    field_sources: z.record(path, refs("source")).optional()
  };
  schemas[kind] = z.strictObject({
    frontmatter: z.strictObject({
      kind: z.literal(kind),
      id: kind === "person" ? z.literal("PERSON") : ref(kind),
      ...common, ...evidence,
      supersedes: ref(kind).optional(),
      ...properties
    }),
    body
  });
}
```

`disclosure` always has an explicit policy. A field rule replaces the default for that field. `restricted` requires instructions even for an individual field. Use the same paths in `field_sources` to identify supporting Sources from the record's `sources` list. The default applies to the Markdown body. Separate assertions when different parts of a body need different permissions.

### Person

Use local keys such as `education.dispatch_course` for embedded entries. Keys survive edits and reordering. A citation could name `PERSON`, the path `education.dispatch_course.issuer` and the data commit. The path syntax is a proposal for the open citation question in the design.

```js
const key = z.string().regex(/^[a-z][a-z0-9_-]*$/);
const entries = item => z.record(key, z.strictObject(item)).optional();
define("person", {
  name: text,
  contacts: entries({ channel: text, value: text }),
  residence: text.optional(),
  citizenship: list(text).optional(),
  languages: entries({ name: text, background: text.optional() }),
  education: entries({ course: text, issuer: text, when: period.optional() }),
  credentials: entries({
    name: text, issuer: text.optional(), issued: partial.optional(),
    expires: partial.optional()
  }),
  profiles: entries({ name: text, url: z.url() })
});
```

### Role, Product, Engagement and Project

```js
define("role", {
  employer: text, title: text, when: period, location: text.optional()
});
define("product", { name: text, organisation: text.optional() });
define("engagement", {
  name: text.optional(), customer: text.optional(),
  role: ref("role").optional(), products: refs("product").optional()
}, text);
define("project", {
  name: text, roles: refs("role").optional(),
  products: refs("product").optional(), engagements: refs("engagement").optional()
});

const context = {
  role: ref("role").optional(), roles: refs("role").optional(),
  engagement: ref("engagement").optional(), engagements: refs("engagement").optional(),
  product: ref("product").optional(), products: refs("product").optional(),
  project: ref("project").optional(), projects: refs("project").optional()
};
```

### Skill and Source

A Skill's usage entries describe additional experience. The reader also finds Claims referencing the Skill. A Source needs original text or a locator, and never needs to cite itself.

```js
define("skill", {
  name: text, aliases: list(text).optional(),
  knowledge: text.optional(), limitations: text.optional(),
  usage: list(z.strictObject({
    ...context, when: period.optional(), description: text
  })).optional()
});
define("source", {
  type: z.enum(["conversation", "personal_account", "document", "external_reference"]),
  title: text, locator: text.optional()
});
schemas.source = schemas.source.refine(
  record => Boolean(record.body.trim() || record.frontmatter.locator)
);
```

### Seven Claim kinds

The person is the subject of this single-person bank. `actor` identifies who performed the work. `involvement` describes the person's part. Use `[none]` only for confirmed absence of involvement and `[unknown]` for missing information.

```js
const participation = z.enum([
  "owned", "led", "implemented", "contributed", "advised", "proposed", "reviewed"
]);
const attribution = z.strictObject({
  actor: z.enum(["self", "team", "customer", "organisation", "other", "unknown"]),
  involvement: z.union([
    list(participation).refine(xs => new Set(xs).size === xs.length),
    z.tuple([z.literal("none")]), z.tuple([z.literal("unknown")])
  ])
});
const claim = {
  ...context, skills: refs("skill").optional(),
  examples: list(id).optional()
};
const work = { ...claim, attribution };
const intent = { addresses: refs("problem").optional(), supports: refs("objective").optional() };

define("problem", { ...claim, related_problems: refs("problem").optional() }, text);
define("objective", { ...claim, addresses: refs("problem").optional() }, text);
define("responsibility", { ...work, objectives: refs("objective").optional() }, text);
define("decision", { ...work, ...intent }, text);
define("contribution", { ...work, ...intent, implements: refs("decision").optional() }, text);
define("outcome", {
  ...work, related_contributions: refs("contribution").optional(),
  related_decisions: refs("decision").optional()
}, text);
define("perspective", {
  ...claim, type: z.enum(["principle", "opinion", "preference", "lesson"]),
  informed_by: list(id).optional()
}, text);
```

For an aggregate Claim, `examples` lists known instances. A Statement reporting nine audits can link two documented Engagements. Readers must preserve the reported total of nine. Store all quantities, bounds and causal qualifications in prose.

## Checks beyond a single file

| Check | Expected behaviour |
| --- | --- |
| Identity | Require exactly one Person, unique IDs and existing targets of the correct kind. Reject duplicate references and self-links. `informed_by` targets Claims. `examples` targets relevant context records or Claims. |
| Context | Reject both singular and plural forms of the same relationship together. Follow context links only. Report conflicting paths and require disambiguation when one answer is needed. Compute reverse links. |
| Time | Validate interval order where dates are comparable. Reject cycles in `supersedes`. A changed view may supersede an earlier one. Correct ordinary errors through Git history. |
| Provenance | Resolve every field path and require its Source IDs to be a subset of the record's Sources. Check that the cited material supports the Statement and the person's role. |
| Confirmation | Verify the CLI stamp before use. Cover the body, facts, relationships, attribution, time and disclosure. Preserve confirmation on formatting changes and supporting Source additions. Handling removals and replacements remains open. |
| Disclosure | Check every detail used in the response. A linked record's disclosure never changes this record's policy. Keep protected names out of public prose and citations. |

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
field_sources:
  education.dispatch_course: [SOURCE-DISPATCH-INTERVIEW]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: private
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
---
```

### Role

`bank/roles/ROLE-ACME-2024.md`

```markdown
---
id: ROLE-ACME-2024
kind: role
employer: Acme
title: Software Consultant
when:
  from: "2024-01"
  to: "2025-12"
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
---
```

### Product

`bank/products/PRODUCT-PARCEL-QUEUE.md`

```markdown
---
id: PRODUCT-PARCEL-QUEUE
kind: product
name: Parcel Queue
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
---

A service that dispatches parcels to carriers.
```

### Engagement

`bank/engagements/ENGAGEMENT-DISPATCH.md`

```markdown
---
id: ENGAGEMENT-DISPATCH
kind: engagement
customer: Example Parcel Co
role: ROLE-ACME-2024
products: [PRODUCT-PARCEL-QUEUE]
when: "2025-03"
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure:
  default: public
  fields:
    customer: private
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
engagements: [ENGAGEMENT-DISPATCH]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
  - role: ROLE-ACME-2024
    description: Ran internal workshops on retry policies.
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
---
```

### Problem

`bank/claims/problems/PROBLEM-DUPLICATES.md`

```markdown
---
id: PROBLEM-DUPLICATES
kind: problem
project: PROJECT-RETRY-AUDIT
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
addresses: [PROBLEM-DUPLICATES]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
objectives: [OBJECTIVE-REDUCE-DUPLICATES]
attribution:
  actor: self
  involvement: [owned]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
addresses: [PROBLEM-DUPLICATES]
supports: [OBJECTIVE-REDUCE-DUPLICATES]
attribution:
  actor: customer
  involvement: [advised]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
skills: [SKILL-DISTRIBUTED-SYSTEMS]
addresses: [PROBLEM-DUPLICATES]
supports: [OBJECTIVE-REDUCE-DUPLICATES]
attribution:
  actor: self
  involvement: [reviewed, advised]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
related_contributions: [CONTRIBUTION-RETRY-REVIEW]
related_decisions: [DECISION-REQUEST-KEY]
attribution:
  actor: customer
  involvement: [advised]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure:
  default: restricted
  instructions: May be discussed anonymously in a job interview.
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
type: lesson
informed_by: [PROBLEM-DUPLICATES, DECISION-REQUEST-KEY]
valid_from: "2025-03"
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
when: "2026-01-15"
disclosure: private
confirmed_at: "2026-01-15"
confirmation_hash: EXAMPLE-ONLY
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
- **Can the public CV include the figures?** No. An anonymous interview answer can include both figures and must preserve the caveat about the simultaneous changes.
- **Where was the Skill used?** Combine the workshop entry with the incoming Contribution reference. Return each once and leave proficiency to the consumer.
