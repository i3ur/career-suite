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
