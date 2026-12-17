# Evidence Bank v3 · Design guide

**Agreed design** · [Full design](bank-v3.md) · [Schemas and examples](bank-v3-schemas.md)

The bank should answer the questions a CV writer would ask in an interview. A brag book or a digital twin can use the same answers for a different purpose.

**Store what the person confirms. Let each application decide what it means for its audience.** If the bank cannot answer a question, ask the person. A gap in the record tells you nothing about their ability.

## 1. Start with the person's account

Suppose a consultant says this in an interview.

> I reviewed duplicate parcel dispatches and recommended a unique key for each request. The customer added the keys and changed the retry schedule. Duplicates fell from 18 to 3 per week. We never measured the two changes separately.

Save the original account as a **Source**. Then separate the facts that answer different questions.

| Question | Record | What to keep |
| --- | --- | --- |
| What went wrong? | Problem | The service dispatched some parcels twice. |
| What did the consultant do? | Contribution | Reviewed the duplicates and recommended request keys. |
| Who made the changes? | Contribution | The customer added keys and changed the retry schedule. |
| What changed? | Outcome | Duplicates fell from 18 to 3 per week after both changes. |

This distinction matters. The consultant can claim the recommendation. The evidence supports neither personal implementation nor a separate effect for request keys.

## 2. Choose where each fact belongs

**Context** identifies the people, work and capabilities involved. Cite fields directly. For example, cite the Role for an official job title.

| Record | Use it for |
| --- | --- |
| Person | One record for identity, contacts, residence, citizenship, languages, education, credentials and profiles. |
| Role | One job with its employer, title, dates and location. |
| Product | What users receive or use. |
| Project | A specific initiative. It can support several Products or be personal work. |
| Engagement | A customer assignment with a scope, dates and deliverables. |
| Skill | A capability, its aliases, knowledge, practical use and limits. |

Keep organization details in the relevant record. Reference Skills by ID. Add usage directly to a Skill only when other records leave something out.

A **Claim** states one confirmed fact or view in plain language. Choose the type by the question it answers.

| Claim | Question |
| --- | --- |
| Problem | What was wrong or missing? |
| Objective | What result did the person or team want? |
| Responsibility | What was the person accountable for? |
| Decision | What did they choose, why, and what else did they consider? |
| Contribution | Who did what? |
| Outcome | What actually changed? |
| Perspective | What principle, opinion, preference or lesson did the person express? |

Record only what you know. An Objective can stand alone if nobody measured the result. Keep feedback about the person and self-assessed proficiency out of the bank.

Every context record and Claim cites at least one **Source**. A Source can be a conversation, personal account, document or external reference. Preserve the original words or a reference to the original material.

## 3. Connect the records

- Store each link once in a named field. A Contribution lists the Skills it uses. The bank finds Contributions for each Skill from those links.
- Follow context links such as Contribution → Project → Engagement → Role. If the path identifies one Role, use it. If several fit and you need one, ask. Reject conflicting links.
- Record who did the work in `actor` and the person's part in `involvement`. For the customer's implementation above, use `customer` and `[advised]`. Unknown involvement differs from confirmed absence.
- Keep numbers, units, limits and causes in the Statement. Ask for exact figures where useful. Preserve estimates when that is all the person knows.
- Link examples to a confirmed total. If the person reports nine audits and describes two, the total is still nine.

## 4. Confirm what the bank can store and share

1. Keep proposals in the collecting application. Show the person the facts, links, attribution, Sources and disclosure rules together.
2. Set disclosure on every record. Use `public` for details anyone may see, `restricted` with explicit conditions, or `private` for internal use only.
3. Give sensitive fields their own rules. A private customer name can coexist with a public recommendation. Context links do not transfer permissions.
4. Use the [CLI preview and apply workflow](bank-v3.md#confirm-and-maintain-records). After confirmation, let the CLI write the date and hash. Verify the hash before use. Changes to facts, links, attribution, dates or disclosure require confirmation again. Formatting and extra support preserve confirmation when every field keeps its confirmed evidence, including inherited evidence.

If the figures in the example are for anonymous interviews only, a public CV can still say this.

> Reviewed duplicate dispatches and recommended a unique key for each request.

Use the [Bank API](bank-v3.md#bank-api) for evidence and disclosure. Ask the person each time a restricted detail would be used. They may allow a one-time exception. Private details stay internal. The application writes the answer and checks that the text, citations and combined details reveal no protected information.

## 5. Preserve history and reuse the facts

Use one Markdown file per record. Put fields in YAML front matter and prose in the body. Keep descriptive IDs stable. Correct errors under the same ID. When a view changes, date both Perspectives and link the new one to the old one with `supersedes`.

Git preserves earlier versions. Cite the records, fields and context used. Cite a commit only if every input matches it. Otherwise the consumer keeps a private snapshot and digest with the Revision.

Applications derive achievements, proficiency, tenure and job fit. The CV application owns Wordings and approvals. [ADR 0001](adr/0001-agent-picks-job-cv-lines.md) still governs CV selection.

Before migration, [review the file contract decisions](bank-v3.md#file-contract-decisions). Map each old ID to its new records or fields. Preserve restrictions and historical citations. Ask the person to resolve ambiguous replacements.
