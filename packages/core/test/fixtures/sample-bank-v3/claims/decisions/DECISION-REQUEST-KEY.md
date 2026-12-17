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
