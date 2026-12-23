# Applications implementation plan

**Status** — First release implemented and tested locally. Later releases remain planned.

**Goal** — Open Applications each morning and see what needs attention, when to act and which outcomes are still unknown.

Ship the first three steps as the first release. Keep the existing Board available throughout. Each step should work on its own and have a separate change for review.

| Step | What the user can do | Depends on |
| --- | --- | --- |
| 1. Status consistency | Trust the board, counters and report | Existing tracker |
| 2. Today | Find upcoming interviews and follow-ups in one view | 1 |
| 3. Reminders | Set, snooze or dismiss a reminder | 2 |
| 4. Timeline | See what happened and when | 3 |
| 5. Analytics | Compare outcomes across groups | 1 |
| 6. Backlog | Choose which saved JD to work on next | 2 |
| 7. Interview workspace | Prepare and record the next step in one place | 3, 4 |

## First release

### 1. Make status consistent across the app

Today, an application with no recorded stage moves to **No response** on the board after 14 days. The **In play** counter still includes it. The report treats the outcome as unknown. A user cannot tell whether they recorded an outcome or the app simply noticed the date.

Keep three questions separate. Status tells us whether an application is active. Stage records how far it got. A reminder tells us when to act. Only a user action can record an outcome.

**Proposed rules for a submitted application with no recorded reply**

| Situation | Board | In play | Response report |
| --- | --- | --- | --- |
| 0–14 calendar days since applying | Applied · Waiting | Yes | Unknown |
| 15 or more days since applying | Applied · Follow-up due | Yes | Unknown |
| Application date missing | Applied · Check date | Yes | Unknown |
| User marks No response | No response | No | Known, no reply |
| A late reply leads to a recruiter call | Interview | Yes | Known, responded |

- [x] Create a shared TypeScript function that takes a row and the local date. Return the board column, action label, active flag and response category. Use it in the server and report. Have the dashboard consume the server result for cards and counters.
- [x] Keep existing status and stage values. Reserve `no_response` for an explicit choice before any reply. Keep interviews and offers active. Exclude drafts, closed rows and confirmed no responses from **In play**.
- [x] Apply the same rules to drag-and-drop and detail edits. Preserve the furthest stage on rejection or withdrawal. If feedback stops after an interview, keep the interview stage. A late reply can replace `no_response` without changing the original application date or sent CV.
- [x] Flag conflicting records for review. Do not rewrite historical outcomes during a scan. Keep the report limited to sent applications and show unknowns separately.

**Acceptance test** — Apply on March 1. On March 15 the card says Waiting. On March 16 it says Follow-up due. No stored field changes overnight. Marking No response removes it from In play and adds one known outcome. Recording a later recruiter call restores it to In play and counts one response. Repeat after a rescan.

### 2. Add Today alongside Board

- [x] Show interviews today and in the next seven days, earliest first. Put past scheduled dates under **Update interview outcome**. Show interviews without a next date under **Waiting for feedback**.
- [x] List due follow-ups, oldest due date first. Show the company, role, reason and relevant date. Open the existing detail panel or interview preparation directly from the item.
- [x] Show a small list of starred saved JDs with a link to the full backlog. Keep this separate from overdue work.
- [x] Refresh after edits, rescans and local date changes. Show a clear empty state when nothing needs attention.

**Acceptance test** — Use one past interview, one future interview, one overdue application and one closed application. Each open item appears in the right section once. Closing an item removes it immediately. Switching to Board preserves access to every row.

### 3. Let users manage follow-ups

- [x] Add **Set date**, **Snooze** and **Dismiss** to Today and the detail panel. Allow a reminder after applying or interviewing. Keep it separate from the scheduled interview date.
- [x] Let an explicit reminder override the 15-day default. Dismiss hides that reminder until the user sets another or a new stage begins. It never records an employer response.
- [x] Suppress reminders when an application closes or the user confirms no response. A scheduled interview takes priority over an old application reminder.
- [x] Store reminders in a separate local file keyed by tracker row ID. Validate dates and handle a missing file as an empty list. Preserve the existing tracker format. Keep reminders in the app. No automatic messages or external calendar changes.

**Acceptance test** — Snooze an overdue item until Friday. It disappears from the due list, survives a restart and rescan, and returns on Friday. Choose **Dismiss**. It stays off the list the next day. Its report category and interview date are unchanged.

### First release verification

- `npm run check` passed type checking, 730 tests across 73 Vitest files and 8 Python tests.
- The March 1 scenario verified the day 15 change, explicit no response and late recruiter call against the CLI report.
- The mixed tracker test verified interviews, closed rows and a follow-up snoozed to Friday. The reminder survived a server restart and rescan. After dismissal on Friday, it stayed hidden on Saturday. Interview dates and the CLI report were unchanged.
- Browser checks at 1280 and 375 pixels used temporary synthetic data. A reminder snoozed in Today appeared in Board details after reload. Choosing **Dismiss** updated both views.
- Board remains the default pending review.

## Later releases

### 4. Show an application timeline

- [ ] Record dated changes to status, stage, interview schedule, assigned CV and reminders. Allow dated notes. Store events locally by row ID and record changes from both the dashboard and CLI.
- [ ] Show existing dated facts as history. Leave missing dates unknown. Never infer that a scheduled interview took place.

**Acceptance test** — Reschedule a call, add a note and record a rejection. The timeline shows the sequence and preserves the furthest stage. A rescan adds no duplicate events.

### 5. Bring the outcome report into the dashboard

- [ ] Share the existing report calculations between the CLI and dashboard. Filter by application date, positioning and role family. Show sent, unknown, responded, progressed and offer counts.
- [ ] Display the response rate as responses divided by known outcomes. Show the numerator, denominator and unknown count. Show no rate when there are no known outcomes. Link each count to its rows and flag small samples.

**Acceptance test** — With three replies, two confirmed no responses and five unknowns, both views show 60% (3 of 5 known), with five unknowns. One reply can be a screening rejection. It counts as a response but does not count as progress.

### 6. Help users prioritize the backlog

- [ ] Add filters for starred JDs, location and availability. Offer sorting by current Fit and posting date when available. Label missing or stale Fit and unknown dates. Never substitute a CV date for a posting date.
- [ ] Reuse the availability check and show why each JD appears near the top. Keep manual stars and a way to see all saved JDs.

**Acceptance test** — A starred JD without Fit remains visible. A stale Fit is clearly marked and does not outrank a current Fit on that sort. Changing the sort leaves the tracker untouched.

### 7. Put interview preparation in one place

- [ ] Bring together the saved JD, explicitly assigned CV, interview schedule, existing preparation pack, relevant Stories and Gaps. Reuse the current preparation service.
- [ ] Let users record notes, the outcome and a follow-up date from the same view. Show a clear action for missing materials. Never guess which CV was sent.

**Acceptance test** — Open an interview with no assigned CV. Preparation remains available and the page offers a CV picker. Record feedback and a reminder. Verify the timeline, Today and Board agree.

## Implementation and release checks

Start in `apps/applications/`. The relevant files are `src/tracker.ts`, `src/scan.ts`, `src/server.ts`, `src/report.ts` and `web/index.html`. Keep the first change focused on the rules and existing views. A dashboard rewrite is outside this plan.

- Use synthetic fixtures and a fixed local date. Test the day boundary, missing dates, late replies, closed rows, edits through both UI paths and repeat scans.
- Keep `tracker.json` as the source for application records and `tracker.md` as an export. Keep derived labels out of both. Verify older trackers work without new files. Test that deleted drafts cannot leave reminders attached to a later row with the same ID.
- Run `npm run check` after code changes. Test the dashboard against temporary data on desktop and a narrow screen. Update the Applications README and affected workflow instructions with each release.
- Before making Today the default, walk through the first three acceptance tests together. Keep Board accessible in one click.
