# How to model professional experience in Bank v3

Imagine a CV writer proposes this line for Alex, a software consultant.

> Implemented request keys and cut duplicate dispatches from 18 to 3 per week.

Would you publish it? Here is the relevant part of Alex's [original interview](../../packages/core/test/fixtures/sample-bank-v3/sources/SOURCE-DISPATCH-INTERVIEW.md), paraphrased from the synthetic example.

> I recommended a unique key for each request. The customer added the keys and changed the retry schedule. Over the next month, duplicate dispatches fell from 18 to 3 per week. We never measured the effects separately. Keep the customer's name private. Share the results only in anonymous job interviews.

The proposed line gets the numbers right and makes three mistakes. It gives Alex credit for implementation, attributes the entire improvement to one change and publishes a restricted result.

**The bank should answer the questions a careful interviewer would ask before writing that line.** A CV writer, a brag book and a digital twin can then use the same answers. Each application chooses what matters to its audience and stays within the evidence and disclosure rules.

This lesson follows the [v3 sample bank](../../packages/core/test/fixtures/sample-bank-v3). It explains the design. The [schema reference](bank-v3-schemas.md) gives complete files, and the [implementation plan](bank-v3-implementation.md) tracks adoption by the applications.

## 1. Start with the questions another reader might ask

Save the original account once as a **Source**. Then ask which parts a reader might need independently. In Alex's case, a hiring manager could care about ownership, technical judgment or measured results. Each answer has a different boundary.

| Question | Record | What the interview supports |
| --- | --- | --- |
| What went wrong? | Problem | After a timeout, the service sometimes dispatched a parcel twice. |
| What did the customer want? | Objective | Fewer duplicates without losing valid requests. |
| What did Alex own? | Responsibility | The technical review and delivery of recommendations. |
| What did Alex do? | Contribution | Reviewed duplicate dispatches and recommended a unique key per request. |
| Who chose the approach? | Decision | The customer chose to reuse the same key on retries. |
| What changed? | Outcome | Duplicates fell after two changes. Their individual effects remain unknown. |
| What did Alex learn? | Perspective | Check what happens when a successful request loses its response. |

These are the seven kinds of **Claim**. Each Claim begins with a Statement in plain language. The kind tells a reader what question that Statement answers. A Decision can include the reasoning and alternatives. A Perspective records an expressed principle, opinion, preference or lesson. Alex's lesson is useful to a digital twin because Alex actually expressed it.

**Split an account when the answers differ in ownership, scope, permission or likely use.** Keep qualifications beside the assertion they limit. Separating the figures from the warning about two simultaneous changes would make the numbers easier to misuse.

Try answering one more question. *Did the customer preserve every valid request?* The interview gives an Objective and no measurement of lost requests. The answer is unknown. A collecting application can ask Alex for evidence. It keeps any proposed answer outside the bank until Alex confirms it.

## 2. Give each fact one home

Alex's job, customer assignment, audit and the dispatch service each answer a different question. Consider what happens when the audit ends. The service keeps running. The customer could commission another audit, and Alex could work on it under a different employer.

| Context record | What it identifies | Why it has this boundary |
| --- | --- | --- |
| Person | Alex | One record holds contact details, languages, education and credentials. Each entry can be cited separately. |
| Role | Software Consultant at Acme | The official title and dates belong to the job. A CV can cite the title directly. |
| Product | Parcel Queue | The service users rely on can outlive several initiatives. |
| Engagement | The customer's dispatch review | The assignment defines the customer, time and agreed scope. |
| Project | The retry audit | The initiative describes the work. A personal Project can exist without an employer or customer. |
| Skill | Distributed systems | A stable reference connects practice across jobs and projects. |

Embed the employer on the Role, the customer on the Engagement and an institution on the relevant Person entry. Each has a clear place already. A separate Organisation record would add another link for the reader to follow.

A Source answers a different question again. It tells us where an assertion came from. A conversation, personal account, document or external reference can support many records. Keep the original account intact so a later reader can investigate a detail the first interviewer missed. Confirming what an old CV said still leaves room to correct an error in it.

## 3. Store the link once and follow it in either direction

Here is part of the [Contribution](../../packages/core/test/fixtures/sample-bank-v3/claims/contributions/CONTRIBUTION-RETRY-REVIEW.md). This excerpt leaves out administrative fields.

```yaml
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
```

The field names explain the relationships. Read the diagram in the direction of each stored reference.

```mermaid
flowchart LR
    C[Contribution] -->|project| P[Retry audit]
    C -->|skills| S[Distributed systems]
    P -->|engagements| E[Dispatch review]
    E -->|role| R[Software Consultant]
    E -->|products| D[Parcel Queue]
```

**Which job should receive this CV bullet?** Follow the Project to its Engagement and then to the Role. Only one Role fits. Repeating it on the Contribution would create another place to update. If two Roles fit, record the specific Role when known. Ask before placing the bullet if it remains ambiguous. A conflicting explicit Role needs correction.

**Where did Alex use distributed systems knowledge?** Read the Skill link backwards. The bank computes that connection. The [Skill record](../../packages/core/test/fixtures/sample-bank-v3/skills/SKILL-DISTRIBUTED-SYSTEMS.md) also stores workshop usage because no separate Claim describes those workshops. Copying the audit into that list would count the same evidence twice.

This is why a Skill has knowledge, usage and limitations. Alex understood retry policies and taught workshops. Alex also confirmed that they did not operate the customer's production service. An application evaluating an operations role can weigh those details. A permanent proficiency rating would hide the distinction. Consumers also choose their own skill categories.

## 4. Separate the actor from the person's involvement

Compare the same two fields on three records.

| Record | Actor | Alex's involvement |
| --- | --- | --- |
| Contribution | `self` | `reviewed`, `advised` |
| Decision | `customer` | `advised` |
| Outcome | `customer` | `advised` |

This distinction determines which verbs a writer can defend. Alex **owned** the review, **recommended** keys and **advised** the customer. The customer **decided** and **implemented**. Multiple involvement values can describe someone who both led and implemented work. Use `unknown` when the account is silent and `none` only when the person confirms no involvement.

The [Outcome](../../packages/core/test/fixtures/sample-bank-v3/claims/outcomes/OUTCOME-DUPLICATE-DISPATCHES.md) links to the Contribution and Decision. Those links help a reader find related work. The Statement explains how much causality the evidence supports.

Keep quantities in the same prose as their units, time window and limitations. If Alex remembers “a big drop,” ask for the baseline, final rate and observation period. Preserve an estimate if that's all Alex knows. The bank avoids a second numerical representation that could drift from the account.

The same rule applies to totals. Suppose Alex later confirms nine audits and describes two. Keep the reported total in an aggregate Claim and link the two known examples through `examples`. The answer is nine. Counting files gives two, and adding the examples to the total gives eleven.

## 5. Decide what can leave the bank

**Context travels through links. Permission stays with the detail.** The customer name is private on the [Engagement](../../packages/core/test/fixtures/sample-bank-v3/engagements/ENGAGEMENT-DISPATCH.md). The recommendation is public. The Outcome carries a restriction on its entire body. This lets a writer describe the work without exposing the customer or the results.

Every record, including each Source, needs an explicit disclosure policy. A collector can suggest public. The person confirms the choice. Restrict a fact because it is sensitive, and give that reason. Leave the choice of document to each application. Private details stay internal. For each restricted use, show the person the exact value, instructions, audience and purpose and obtain explicit permission for that use. Silence means omit it.

Now rewrite the opening line for two audiences.

**Public CV**

> Reviewed duplicate parcel dispatches and recommended a unique key for each request.

**Anonymous job interview, after permission for this use**

> I recommended a unique key per request. The customer added the keys and changed the retry schedule. Over the next month, duplicates fell from 18 to 3 per week. We couldn't isolate the effect of either change.

The writer still needs to check whether the combined details identify the customer. Keep record IDs and supporting citations in the application's private evidence record.

A brag book could group the review and the recommendation into an achievement. A digital twin could explain Alex's lesson about lost responses. These are different readings of the same experience. The applications own the generated narratives, CV Wordings and approvals. The bank stores the confirmed answers.

## 6. Keep the answer trustworthy as it changes

The bank uses one Markdown file per entity. YAML front matter holds the fields software needs to follow and check. The body keeps prose readable, including reasoning that would be awkward to divide into fields. Descriptive IDs stay fixed when names change.

The person confirms the proposed facts, attribution, links, Sources and disclosure together. The CLI writes the confirmation date and hash. Readers check the hash before relying on a record. The stamp detects changes to covered content. It cannot prove a recollection was correct.

| Later discovery | How to handle it |
| --- | --- |
| Alex finds another report supporting the same figures. | Add it as supporting evidence. Preserve the confirmed evidence for every field. |
| Alex discovers the original rate was miscopied. | Correct the same Outcome and confirm the change. Git preserves the earlier version. |
| Alex changes their approach to retry design. | Keep the old Perspective with its validity period. Record the new Perspective with its known dates. |
| A reader asks what an earlier CV was based on. | Retrieve the cited fields and context at the recorded Git commit. If the inputs were uncommitted, the application needs its saved snapshot and digest. |

## Check your understanding

A colleague says, “I led a pilot to shorten onboarding. We tried it with six teams. Nobody tracked completion time.”

Before reading on, decide which Claims you would propose and what you would ask next.

**One defensible answer** is an Objective to shorten onboarding and a Contribution describing leadership of a pilot with six teams. Keep the number with the pilot. Six teams tells us its reach. It tells us nothing about time saved. Ask who carried out the pilot and whether anyone observed a result through another measure. Leave the Outcome open until there is an answer.

For the full set of rules, continue with the [design](bank-v3.md). To follow the example file by file, open the [linked records](bank-v3-schemas.md#examples).
