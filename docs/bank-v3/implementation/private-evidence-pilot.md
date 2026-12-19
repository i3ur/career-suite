# Private evidence pilot

[Implementation plan](../bank-v3-implementation.md) · Previous: [I4. Build the migration tools](i4-migration-tools.md) · Next: [I5. Move readers behind the shared interface](i5-readers.md)

- **Split Claims when the facts stand on their own.** The first pilot kept the original request in the Contribution as context. The other actor's immediate response stood on its own as an Outcome. The later decision remained unknown.
- **Cite evidence at the Claim or existing field level.** In the second pilot, a measured change and a reported effect each answered a useful question and had a different Source. Each became its own Outcome, linked to the same Contribution. The combined version listed both Sources for the whole body.
- **Defer finer citations.** Keep the current citation format. Revisit citations within a Claim body if a concrete case needs distinct Sources and splitting the Claim would lose meaning.

- **Keep reusable permissions in the consumer.** CV-only facts stay restricted in the bank. The [CV workflow](i6-cv-workflow.md#reusable-cv-permissions) will check existing permission for each request when app work resumes.

Both pilots passed isolated bank preview. Their Markdown, YAML and source mapping stay in private review outside the bank and public checkout. Both drafts remain unconfirmed. Publishing records, changing the live bank and resuming app work each require a separate user decision.
