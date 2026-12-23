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
