# How we prepared the Evidence Bank for v3

Imagine you open a CV after migrating the bank. Every citation resolves, every number matches the old file, and the CV now credits you with work a customer did. How could the migration have passed?

A citation can point to the right project and still support the wrong sentence. We designed the migration around three questions. **What happened? What evidence supports that account? Who may use it, and for what purpose?** We checked each question separately.

The approved v3 candidate is frozen and stored separately. V2 remains active. This guide explains the decisions behind the migration. The [migration plan](bank-v3-migration.md) gives the procedure and release checks.

## Follow one Claim through the migration

Suppose a v2 Claim summarized the [synthetic dispatch interview](../../packages/core/test/fixtures/sample-bank-v3/sources/SOURCE-DISPATCH-INTERVIEW.md) like this.

> Alex recommended request keys. The customer implemented them and changed the retry schedule. Duplicate dispatches fell from 18 to 3 per week.

The interview adds two important limits. Nobody measured the two changes separately. Alex asked that the figures be shared only in anonymous job interviews.

### Decide what a reader can ask separately

We would keep the interview as a private **Source**, the original account behind the facts. Then we would map the same old Claim to several destinations.

| Reader’s question | Destination | What the answer must preserve |
| --- | --- | --- |
| What did Alex do? | Alex’s Contribution | Alex recommended a unique key per request. |
| Who changed the service? | Customer’s Contribution | The customer added keys and changed the retry schedule. |
| What changed afterward? | Outcome | Over the next month, duplicates fell from 18 to 3 per week. The individual effects are unknown. The figures are restricted. |

This split lets someone cite Alex’s advice without disclosing the figures. The trade-off is that the old ID now has several possible replacements. We keep all destinations in a private mapping so each application can choose the evidence relevant to its own sentence.

The [evidence pilots](implementation/private-evidence-pilot.md) helped us decide where to stop splitting. A request can stay with the work it explains. An immediate response can stand on its own even if the eventual decision is unknown. A measurement and a reported effect deserve separate Outcomes when different Sources support them. We kept citations at the Claim or field level. We would revisit finer citations if splitting a passage destroyed its meaning.

### Test the old wording against the new evidence

Suppose an old CV contained the line “Implemented request keys and cut duplicate dispatches from 18 to 3 per week.” Attaching all three new records would make every reference valid. Three problems would remain.

1. **Attribution.** The customer implemented the change.
2. **Causation.** The result followed two changes. We cannot assign the whole improvement to the keys.
3. **Disclosure.** Permission to share figures in an anonymous interview does not cover a CV.

“Recommended a unique key per request to help detect duplicate dispatches” is a narrower candidate for review. The previous CV stays exactly as sent. The CV application must check the new line’s evidence, permissions and approval before reuse.

## Account for everything, then decide what belongs in v3

We inventoried a copy of v2, including untracked files, original documents, fields and references. Each meaningful input received a key. The private plan records where it went and why. A single input can feed several records, as above. Several inputs can also support one field, such as a Role title repeated in a Claim.

| Decision | When to use it | What a reader loses or gains |
| --- | --- | --- |
| Record | Evidence supports a fact or a Source worth keeping. | The fact becomes queryable with its evidence and restrictions. Its old location may change. |
| Queue | A material question is unresolved. | The question survives privately without turning an uncertain answer into a confirmed fact. |
| Archive | The material serves another purpose, such as CV selection or audit history. | Bank queries no longer return it. Useful material needs a separate home before the archive is retired. |
| Exclude | Review established that the input should have no active replacement. | The assertion disappears from current answers. The private decision explains the omission. |

Even with complete coverage and an empty queue, some historical details remain unknown. A reviewer can deliberately keep a narrower fact and leave the rest unknown.

We also reviewed references by asking what question would become harder to answer if a link disappeared. A missing connection between an Outcome and the work it describes needs repair. A repeated title can point directly to the Role field. A link used only to select CV text belongs with the CV application. Counting missing edges alone would treat all three cases alike.

## Three decisions that shaped the result

### Correct mistakes while preserving history

Seven pairs of v2 Notes contained corrections. A later Note could change only a figure or its audience. Taking the latest Note alone would erase unrelated details. Keeping both as current evidence could revive a retracted assertion.

We reconciled each pair into one private Source, marked the account as a synthesis, mapped both old IDs and rechecked all ten citing Claims. Independent evidence stayed separate. V2 still reads the old `supersedes` links. In v3 we correct the same fact under its stable ID and use Git for earlier versions. A fact that really changed over time keeps its historical dates. This choice makes version history important when investigating a correction.

### Be explicit about missing originals

We found 113 historical interview references without original transcripts. A label tells us where someone once attributed a statement. It cannot establish the exact words or their context. We looked for other evidence, narrowed unsupported details, collected fresh answers where useful and excluded unsupported assertions. A new conversation Source records what the person confirmed later. It cannot reconstruct the missing transcript.

### Keep reusable permissions with the application

The bank keeps CV-only facts restricted. The CV application is responsible for carrying forward verified permission for the same fact, field, audience and purpose. This keeps CV rules out of the bank but leaves work for the consumer. Reusable grants are still pending. A grant must stop applying if support or policy changes, and it must never silently authorize a model call, an interview or another application.

## What the rehearsal proved

We separated preview, approval, staging and activation so that inspecting a proposal could never publish it.

| Stage | What we checked | Limit of that check |
| --- | --- | --- |
| Unsigned rehearsal | Repeated conversions agreed. All 4,537 inputs from 519 files had a disposition. | Coverage cannot establish truth, attribution or appropriate disclosure. |
| Private approval | The receipt covered 539 records, 249 archive actions and 26 exclusions, totaling 814 decisions. | Approval covers the reviewed snapshot. Changed evidence can reopen dependent decisions. |
| Detached staging | All 539 confirmed records matched the proposal. All 165 attachments matched byte for byte. The review queue was empty. | A valid bank cannot verify every sentence an application might generate. |
| Disclosure checks | Across 8,708 checks, the bank returned no values without permission. | A reader can still infer sensitive information from a combination of permitted details. Review the final output too. |
| Isolated switch and restore | The restored v2 tree matched the original paths, bytes and permission modes. Repeating restore changed nothing. | The drill exercised bank copies. It did not restore live applications and their saved state. |

One failed check explains why we compared more than file contents. Copying the candidate changed 15 directory modes from `0700` to `0755`, giving group and other users directory access the original modes withheld. The check stopped the drill before activation. We restored the modes on the copy and verified the whole tree again.

## What remains before a live switch

The CV application still needs to review 19 mappings with multiple destinations against the actual Wordings. Applications must also demonstrate that older exports remain accessible, protected information stays private and recovery restores the bank and matching application state together.

Before any switch, compare the current v2 inputs with the approved snapshot. If they differ, review the affected decisions and rebuild the candidate. A live switch requires [release verification](implementation/i7-rehearse-and-release.md) and separate approval. If recovery becomes necessary, preserve new work before restoring the previous selection. See the [rollback procedure](bank-v3-migration.md#7-roll-back-or-close).

**A useful final test** is to pick one old sentence and trace it in both directions. Can you find the original account, explain every change in meaning, identify who may use the result and still open the historical document unchanged? That exercise catches problems a file count cannot.
