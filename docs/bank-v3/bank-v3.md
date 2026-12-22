# Evidence Bank v3

[Worked lesson on modeling experience](bank-v3-modeling.md)

See [Bank v3 data schemas and examples](bank-v3-schemas.md) for the implemented file contract and a complete set of linked records.

The [implementation plan](bank-v3-implementation.md) covers delivery and testing. The [migration plan](bank-v3-migration.md) covers review, activation and rollback.

**Agreed design · 17 December 2026**
The [glossary](../../GLOSSARY.md) and [Bank v2 schemas](../../packages/core/src/bank-v2/schemas.ts) describe the running system. I1–I3 implement the file contract, evidence queries and confirmed writes. The bank CLI supports both versions. Applications still use v2. Reading a bank changes no files.

## What should the bank answer?

A CV writer preparing for an opening should be able to interview the bank. What problem did you face? What did you personally do? Why that approach? What changed, and how do you know? Which details may appear in this CV?

The same account should let a brag book group accomplishments by period and a digital twin explain a decision in the person's own terms. Store the confirmed experience once. Each application decides which questions to ask, what conclusions it can support and how to present them.

When an answer is missing, the application asks the person and keeps the proposed addition outside the bank until confirmed. A missing answer means **unknown**. It does not establish a lack of experience.

## What the bank stores

There are six kinds of context, seven kinds of Claim and one kind of Source. All are independently citable. A consumer can cite a Role's title directly without maintaining a second Claim for it.

### Context

| Entity | What belongs here |
| --- | --- |
| Person | One record with identity, contact details, residence, citizenship, languages, education, credentials and professional profiles. Individual fields and entries can be cited separately. |
| Role | One job, with employer, official title, dates and location. A function performed on a project can be recorded as a Responsibility. |
| Product | Something developed or delivered to users. It can outlive a Project and span several Projects. |
| Project | A distinct initiative, including personal work. It may serve multiple Products or have no Product. |
| Engagement | A bounded customer assignment with scope, dates and deliverables. Reviewing a customer's Project does not imply building it. |
| Skill | A named capability with optional aliases, knowledge, usage and factual limitations. Reference its ID wherever it was applied. |

Embed organisation details where they matter, such as the employer on a Role, customer on an Engagement, or issuer of a credential on Person.

Keep Skills flat. A consumer can collect usage by following references to the Skill. Use the Skill's own usage entries for additional context or experience that has no natural home in another record. Avoid repeating a Contribution's text or manually maintaining its reverse link. A Skill can describe theoretical understanding without implying practical work. A language certificate records an awarded level. The bank stores no personal proficiency ratings or skill taxonomy.

### Claims

A Claim is a confirmed assertion about the person's experience or views. It is a shared contract across the following kinds. Each has a natural-language Statement that stands on its own when a consumer retrieves it.

| Kind | Question answered | Example named relationships |
| --- | --- | --- |
| Problem | What was wrong or missing? | `related_problems` |
| Objective | What did someone want to achieve? | `addresses` Problems |
| Responsibility | What was the person accountable for? | `objectives` |
| Decision | What choice was made, why, and which alternatives were considered? | `addresses` Problems, `supports` Objectives |
| Contribution | What work was performed and by whom? | `addresses` Problems, `supports` Objectives, `implements` Decisions, `skills` |
| Outcome | What actually changed? | `related_contributions`, `related_decisions` |
| Perspective | What does the person think, prefer or take away from experience? | `informed_by` Claims |

Perspective has four subtypes, **principle**, **opinion**, **preference** and **lesson**. A career goal belongs in Objective. A preference for a particular working environment belongs in Perspective. Record a person's stated views directly. A consumer that infers a view from their actions must label it as an inference.

Use only the parts of an experience that are known. An Objective can exist without a Problem. A completed Contribution can have an unknown Outcome. Keep intentions, observed results and attribution distinct. Feedback received about the person is outside the model. Work such as coaching colleagues or collecting product feedback can still be a Contribution.

### Source

A Source preserves the origin of information. Subtypes include conversation, personal account, document and external reference. A short clarification and a detailed original narrative can both live in a Source's Markdown body. Preserve the person's words, the origin and relevant dates. One Source can support many records, and one record can cite many Sources.

Confirming a Source establishes what it records. An old document can contain a mistake. Resolve conflicts before promoting an assertion from it into current knowledge. Keep generated interview answers and other application-specific narratives with their application.

## Files and confirmation

Use one Markdown file per entity, with YAML front matter for structured properties and a Markdown body for prose. Use a single `person.md`, folders for the other context kinds and Sources, and a folder per Claim kind under `claims/`. Indexes and reverse links can be rebuilt from these files.

| Shared property | Rule |
| --- | --- |
| `id`, `kind` | Required. Choose a descriptive, immutable ID. Renaming a Product leaves its ID intact. |
| `sources` | At least one Source reference for every entity except a Source. Keep the connection to specific fields when different Sources support different details. |
| `disclosure` | Required on every entity, including Sources. See disclosure rules below. |
| `confirmed_at`, `confirmation_hash` | Required. The CLI writes them after the person confirms the content. |
| `when` | When an event happened. Preserve known precision, including a year, month or interval. |
| `valid_from`, `valid_until` | Optional period during which a fact or view applied. |

### What changes require confirmation?

1. The collecting application presents the assertion, its context, attribution, evidence and disclosure together. The person confirms the proposed content. Only confirmed records enter the bank.
2. The CLI computes a hash over the meaningful content, including the body, embedded facts, attribution, context references, relationships, time and disclosure. Exclude the stamp itself. Formatting-only changes and adding supporting Sources preserve confirmation.
3. Readers verify the hash. An invalid record cannot supply confirmed facts. A matching hash detects whether covered content changed since stamping. It cannot establish that the account is true.
4. Correct a mistake under the same ID when the assertion keeps its identity. Git preserves earlier text. For an opinion that genuinely changed, keep the earlier Perspective with its validity period and record the new one with its known dates.

A consumer that needs reproducibility records the data repository commit, entity IDs and cited fields or entries. Include any context used to interpret the assertion. A commit identifies the content only if it includes the relevant files and changes. Never use a later record under the same ID as proof of what a historical CV said.

## Confirm and maintain records

Use an isolated v3 directory. The applications and `bank init` still use v2. The commands below run from the suite root. Keep the input JSON and preview private and outside the bank. For example, an existing bank could receive this batch.

```json
{
  "create": [
    {
      "frontmatter": {
        "id": "SOURCE-TEST-REVIEW", "kind": "source", "type": "conversation",
        "title": "Test review", "disclosure": "private"
      },
      "body": "I reviewed the test plan."
    },
    {
      "frontmatter": {
        "id": "CONTRIBUTION-TEST-REVIEW", "kind": "contribution",
        "attribution": { "actor": "self", "involvement": ["reviewed"] },
        "sources": ["SOURCE-TEST-REVIEW"], "disclosure": "public"
      },
      "body": "I reviewed the test plan."
    }
  ]
}
```

Each optional array has one purpose. `create` adds full records with new descriptive IDs. `update` replaces full records under existing IDs, so include every field to keep. `delete` lists IDs. Mention each ID once per batch. For first intake select an absent or empty directory with an existing parent and include Person and its Source together. Each new record needs an unused file path. Even an empty directory at that path blocks creation.

Keep each bank outside every other bank. Maintenance, `init` and `convert` check destination ancestors for a bank manifest or sibling lock, including through parent directory aliases. The lock protects an empty bank during first intake and a missing bank between renames. Another tool's lock can also block maintenance. Check which tool owns the reported file before attempting recovery. Use the actual v3 bank directory for reads, writes and recovery. A symbolic link to the bank would point these commands to a different lock file.

Omit all stamp fields, evidence baselines, Wordings and approvals. The CLI reserves removed record IDs and local entry keys in `.retired.json`. Preserve this file with the bank.

```bash
npm run --silent bank -- preview --bank DIR --from FILE
# Only after the person confirms the exact preview
npm run --silent bank -- apply --bank DIR --from FILE --preview TOKEN --confirmed-by-user
npm run --silent bank -- check --strict --bank DIR
```

Preview validates the resulting bank in memory. It shows before and after values, affected fields, Sources, links, context and incoming references, including indirect dependencies. A blocked deletion reports broken references. Resolve them explicitly. Each consumer checks its own documents. Use `v3.previewProposal(dir, input)` for the same private review in code.

The token binds the preview, proposal, directory and entire bank, including file permissions and untracked attachments. Changes require a fresh preview and confirmation. A preview stays valid across midnight. Apply dates new confirmations on the UTC day of publication. The flag records the caller's assertion of consent. The caller must ask the person. A decline needs no command. Only apply publishes new stamps. Additional support can retain an existing stamp only if every confirmed link remains, including support inherited by a field.

Use `stats`, `show ID` and `check` with `--bank DIR` for private read-only inspection. V3 always checks the whole bank and stops at the first structural error, including with `--strict`. Agents can separately ask about missing measurements, responsibility and scope. `fmt` canonicalises record files and keeps stamps. Invalid stamps block formatting and proposals. Restore a verified version before proposing a correction.

### Publication and recovery

Apply and v3 formatting use an exclusive sibling lock and a complete sibling copy. The writer prepares a private lock file and publishes it with an exclusive hard link. The lock holds the writer PID, time, transaction ID, fingerprints and lists of paths, permissions and file hashes for both versions. A crash before linking may leave an inactive private temporary file. It cannot block a retry.

After acquiring the lock, the writer rechecks the bank location and fingerprint. It checks the fingerprint again before replacement. Staging starts in a private directory. Each file gets its final name only after the write or copy finishes. Recovery can discard an interrupted write under its transaction-specific temporary name. Existing files and directories keep their ordinary Unix access modes. New directories and files default to owner-only access. The writer rejects setuid, setgid and sticky bits before publication. The owner must be able to read files and traverse and read directories in the copy. The writer validates the copy, renames the original to a backup, then renames the copy into place. Readers can briefly fail. Use one local filesystem supporting hard links and cooperating CLI writers. Avoid manual edits during a write. Symlinks and special files are unsupported. Allow room for another copy.

After an interruption run `npm run --silent bank -- recover --bank DIR` with the same directory. Reads never repair a bank. Recovery refuses a live writer or another live recovery. Repeat the command if recovery itself was interrupted.

- Before publication, keep the verified original and discard known staging files.
- Between renames, restore the verified backup.
- After publication, keep the validated new bank and finish removing verified backup files.

Recovery checks remaining files against the lock before cleanup. It can grant the owner write access to verified, detached directories for removal. The live bank keeps its permissions. If the CLI reports publication succeeded but cleanup failed, run `recover` before doing anything else. The changes are already in place. If ownership or contents are uncertain, preserve the lock, stage, backup and live directory for inspection. Check the reported outcome before retrying. Never merge directories or replay individual records. This procedure covers process interruption. It offers no guarantee against disk failure or power loss.

## Resolving relationships

Store each relationship once using a named property. Derive the reverse lookup. For example, a Contribution names the Decisions it implements. Opening a Decision can then show every implementing Contribution.

- An Engagement can reference a Role and Products. A Project can reference Roles, Engagements and Products. A Claim can name its relevant context directly.
- Follow context references to resolve missing information. If all applicable paths lead to one Role, use it. If two Roles are possible, require an explicit choice when the answer needs a specific Role. A fact that applies to both can retain both.
- Reject contradictory links. An explicit choice can narrow a set of valid candidates. It cannot silently put work under an unrelated employer.
- Leave genuinely absent context empty. A personal Project needs no employer. Sharing a Skill or Source with another Claim never establishes a shared Role.
- Preserve confirmed totals as aggregate Claims and link known examples. If a person reports nine audits and describes two individually, the total remains nine. Never assume that the list is exhaustive or add the two examples to the total.

Multiple declared Roles confirm that the fact applies to each. Multiple inherited Roles remain alternatives. For example, a Project spanning Acme and Globex allows a Contribution to specify Acme, Globex or both. A different employer conflicts with that Project. Correct the context before using the bank. Missing context alone is valid. Keep each Product and employer on its original path. Combining two flat lists can put work under the wrong employer.

### Time as evidence

Keep `when` on the record or entry that supplies it. A three-year Project does not establish three years of personal Skill usage. Consumers interpret event dates, recency and duration. A missing date stays unknown. The Bank API does not filter experience by period or calculate tenure.

Use `valid_from` and `valid_until` for known validity bounds. Compare dates only at shared precision. A transition in July without a day is uncertain for a date within that month. Preserve observation dates in the account. Neither observation nor confirmation establishes the start of validity. Use Git or a snapshot to inspect earlier versions.

### Attribution and precision

Use structured attribution for Responsibilities, Contributions, Decisions and Outcomes where applicable. Record the actor separately from the person's involvement. Actor values are `self`, `team`, `customer`, `organisation`, `other` and `unknown`. Involvement can combine `owned`, `led`, `implemented`, `contributed`, `advised`, `proposed` and `reviewed`. Reserve `none` for confirmed absence of involvement. Use `[unknown]` for unknown involvement.

If a consultant recommends a fix and the customer implements it, record who did each part. A consumer may credit the consultant with the recommendation. It cannot credit them with implementation based on the customer's result.

Keep quantities, units, bounds, scope and causal nuance in the Statement. Ask for precise figures when useful. Preserve genuine uncertainty and avoid invented precision. A relationship to an Outcome establishes relevance. The Statement explains whether the work caused the result, contributed alongside other changes, or merely preceded it.

## Disclosure

Every entity explicitly declares `public`, `restricted` or `private`. The collecting agent will usually propose public. Omitting the decision is invalid. Private details are for internal reasoning only.

**The bank records how sensitive a fact is. Each application decides where to use it.** Public means anyone may read the fact. Restricted means it is sensitive. Its instructions give the reason and any condition, such as “The customer is confidential. Leave out the name.” Never name an application or document there: “CV use only” says nothing about the fact and gives the next application no answer. A fact that is only unsuitable for a CV is public in the bank and left out by the CV app.

A field can override its entity's policy. **Disclosure does not propagate through context links.** A private customer name can coexist with a public technical result. A private Source can support a separately confirmed public Statement. Readers must check each detail used in an answer, including paraphrases, combinations of facts, rendered citations and identifying IDs. The most specific field rule applies, followed by its nearest parent rule and then the record default.

Keep details with different permissions separate when practical. For example, an Outcome can describe a public improvement while a second, restricted Outcome holds the exact figures. A public answer must not reconstruct those figures from other details.

The bank checks each restricted use independently. Consumers own any standing permission the user has explicitly granted for a specific use. Without a matching grant, the consumer shows the user the exact value, instructions, intended audience and purpose. The user can permit a one-time exception even outside the stated conditions. Silence or refusal withholds the detail. Permission never changes the policy or authorises a future use. Private fields cannot receive an exception. A policy change needs fresh bank confirmation.

## Bank API

Use `readVersionedBank(dir)` from `@career/core`. For `evidence-bank/3`, use `bank.knowledge`. The reader verifies stamps and checks the complete bank before exposing queries. The checked snapshot is immutable. Reopen after changes. This is a local library. Consumers are trusted to use the API and pass through the user's actual decision.

| Internal operation | Result |
| --- | --- |
| `get(id)`, `linksFrom(id)`, `linksTo(id)` | Record or named relationships including the field that holds each link. |
| `cite({ id, path }, asOf?)` | Record or field value with Source IDs, confirmation hash, attribution, dates, validity, policy and context. Omit the path for a whole record. Missing targets or paths fail explicitly. |
| `context(id)` | Declared IDs, applicable IDs and paths for each dimension. Status is `missing`, `resolved`, `multiple` or `ambiguous`. Conflicts fail validation. |
| `relatedExperience(id)`, `skillUsage(id)` | Related records and contextual entries, or a Skill's keyed usage plus incoming Claims. Shared Sources never infer experience. |
| `checkDisclosure(citation, use)` | Internal review result of `allowed`, `requires-permission` or `denied`. Keep requests and diagnostics private. |

For external use, call `await bank.knowledge.release(citations, { audience, purpose }, askUser)`. Request individual fields such as `body` or `education.dispatch_course.issuer`. Whole records, maps, relationship IDs, Source locators and administrative fields stay internal. Plain lists are single values. Each restricted request carries its citation, exact value, confirmation hash, instructions and intended use. The consumer supplies a callback that checks the user’s permission for the current request. Only an explicit true response for that request releases the value. The bank stores no grants. Consumers must never infer consent from instruction text or reuse a one-time answer.

The result contains only permitted values with local numbered labels. Keep supporting paths and IDs in the consumer's private evidence record. The consumer selects evidence, writes answers and reviews attribution, indirect identifiers, paraphrases, combinations of facts and rendered citations. A field policy cannot detect a secret repeated in public prose. Never send raw internal query results to an external audience.

## Worked example

These excerpts omit the stamp and confirmed evidence links. The [complete examples](bank-v3-schemas.md#examples) include both.

**Engagement** — The customer's identity is private.

```markdown
---
id: ENGAGEMENT-DISPATCH
kind: engagement
role: ROLE-ACME-2024
customer: Example Parcel Co
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure:
  default: public
  fields:
    customer: private
---

Review a parcel dispatch service and recommend changes to its retry policy.
```

**Contribution** — The Engagement supplies the Role. The work demonstrates a Skill.

```markdown
---
id: CONTRIBUTION-RETRY-REVIEW
kind: contribution
engagement: ENGAGEMENT-DISPATCH
skills: [SKILL-DISTRIBUTED-SYSTEMS]
attribution:
  actor: self
  involvement: [reviewed, advised]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure: public
---

I reviewed duplicate dispatches and recommended a unique key for each request.
```

**Outcome** — The customer implemented the change. The figures have their own disclosure rule.

```markdown
---
id: OUTCOME-DUPLICATE-DISPATCHES
kind: outcome
engagement: ENGAGEMENT-DISPATCH
related_contributions: [CONTRIBUTION-RETRY-REVIEW]
attribution:
  actor: customer
  involvement: [advised]
sources: [SOURCE-DISPATCH-INTERVIEW]
disclosure:
  default: restricted
  instructions: The customer is confidential. Leave out its name.
---

The customer added request keys and changed its retry schedule.
Duplicate dispatches fell from 18 to 3 per week over the next month.
The effect of each change was never measured separately.
```

A public CV could say “Reviewed duplicate dispatches and recommended a unique key for each request.” With permission for that interview the person could also describe the customer's two changes and the observed figures. Neither answer should claim the person implemented the change or that request keys alone caused the reduction.

## Consumer responsibilities

| Consumer | How it uses the same bank |
| --- | --- |
| CV writer | Turn job requirements into interview questions. Search all eligible knowledge, resolve context and cite the supporting records for each line. Keep Wordings, positioning, target-role tags, Reviews and CV approvals in the CV application. |
| Brag book | Group related work and results into achievements for a period. Count a shared team result once. |
| Digital twin | Explain decisions from accounts and dated Perspectives. Distinguish the person's stated rationale from a possible explanation. |
| Gap checker | Infer demonstrated proficiency, recency and breadth for a particular requirement. Preserve limits on experience. |
| Knowledge quality review | Identify vague statements, missing quantities, unclear ownership and contradictions. Ask focused questions and keep suggestions outside confirmed knowledge. |

Applications also derive tenure, seniority and suitability. A CV line may draw on several Claims and context fields. The approval of that line belongs to the CV workflow. It cannot confirm new bank knowledge.

[ADR 0001](../adr/0001-agent-picks-job-cv-lines.md) remains in force. Agent-selected job CVs can look beyond the Fit and currently pick approved Wordings for experience bullets. Moving Wordings to the CV application requires preserving that selection path. Allowing the initial picker to compose fresh bullets would require revisiting the ADR separately.

## Migration considerations

This design does not initiate a migration. A future migration should be reviewable against the original bank and preserve historical citations.

| Bank v2 material | Proposed treatment |
| --- | --- |
| Role headings, profile Claims and fixed CV details | Reconcile duplicates against Role and Person fields. Keep conflicting values for review before choosing one. |
| Projects and experience Claims | Distinguish Products, Projects and Engagements. Split independent assertions where ownership, context, disclosure or reuse differs. Keep aggregate counts and original accounts. |
| Skill Claims | Extract Skill references, usage, knowledge and factual boundaries. Leave self-ratings out. |
| Notes, imported evidence and Stories | Preserve originals as Sources where available. Keep references to imported material. Separate generated presentation from the person's account. |
| Wordings, approval stamps, Setups and role targeting | Preserve the existing CV material in its application. An old Wording approval cannot confirm a newly split assertion. |
| Visibility | Review the intended audiences. Preserve existing restrictions until the person confirms the new policy. |

Keep a mapping from each old ID to its successor records or fields. Preview ambiguous replacements for current consumers. Leave old Applications, sent Revisions and their citations intact. Never guess which of several successors an old citation meant.

### File contract decisions

**Citations.** Use an immutable record ID and an optional dotted field path. For example, cite `PERSON` and `education.dispatch_course.issuer`. Contacts, languages, education, credentials, profiles and Skill usage use stable local keys. Keep a key through corrections and never recycle it. Reordering a map preserves citations. A removed key fails lookup. Cite a simple list as a whole. Disclosure and field evidence use the same paths.

**Confirmation.** The [v1 hash](bank-v3-schemas.md#confirmation) covers the original record and field Source links. New supporting links may be added and undone. Removing or replacing a confirmed link requires fresh confirmation. The reader and writer verify the stamp. The CLI owns confirmation and its date.

**Revision history.** A consumer may cite a data commit only when every input it used matches that commit, including supporting context. Otherwise it keeps a private snapshot of the exact inputs and their digest with the Revision. This includes untracked inputs. An unrelated local change does not force a snapshot. A corrected number in today's bank must never replace a historical input. Snapshot storage and verification belong to consumers in I6.

Later milestones test ambiguous Roles, aggregate totals, changed Perspectives and historical corrections. The parcel bank already includes a private customer on a public Engagement.
