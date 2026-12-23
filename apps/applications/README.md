# Applications

Saved jobs, stages, interview prep and the outcome report. The tracker scans the job folders in your data folder, keeps one row per job, and serves a dashboard where you record what happened.

## Run

From the career-suite root:

```bash
npm run applications          # scan applications/, then open the dashboard at http://127.0.0.1:8765/
npm run applications:scan     # refresh applications/tracker.json and tracker.md only
npm run applications:report   # response rate and furthest stage, by positioning and role family
npm run applications:report -- --missing   # sent rows with unknown outcomes
npm run applications:cv -- missing         # applied rows with no CV
```

The home screen (`npm start`) can start the dashboard too. The data folder is found like every other app: `CAREER_DATA`, else the `.career-data` file in the career-suite root. Jobs live in `<data>/applications/<company>/job/`, which the CV app's `job-create-jd` skill writes.

## Board and Today

The dashboard opens on **Board**. Choose **Today** above the board to see interviews from today through the next seven days and follow-ups due, oldest first. Past appointments appear under **Update interview outcome** until you clear or change the event. An interview with no next date appears under **Waiting for feedback**.

Choose **Details** to edit the application or **Prepare** for an upcoming interview. Today refreshes after edits, rescans and local midnight. Up to three starred saved JDs appear separately. **View full backlog** clears the search and jumps to the backlog. **Board** returns to the full tracker.

## Choose the next saved JD

The controls above the board filter and sort the **Backlog** column only:

- **Starred**, **Backlog location** (any part of the place) and **Availability** combine. **Show all JDs** clears them and the search. **View full backlog** on Today does the same.
- **Current Fit first** orders JDs by the share of must-haves rated strong. A stale Fit comes after every current one, whatever it scored. JDs with no Fit come last.
- **Newest posting first** uses the date in the JD's own `Posted:` or `Published:` line, as `YYYY-MM-DD`. JDs with no such date come last as **Posting date unknown**. A CV, scan or file date is never used.

Each card says why it stands where it does, and shows its Fit, posting date and availability. Select the star on a card to add or remove it. Filtering and sorting change no files and open no links.

**Is it still available?** in the details checks one posting. The result shows on the card until the dashboard restarts. A closed posting marks an unsent JD as expired. **Could not tell** changes nothing.

## Outcome report

Choose **Report** above the board, or run `npm run applications:report`. Both use the same counts:

- **Sent**: applications marked applied. Drafts never count.
- **Unknown**: sent, with no reliable outcome recorded yet.
- **Responded**: any reply, including a screening rejection.
- **Progressed**: a reply beyond screening.
- **Offers**: the furthest stage is an offer.

The response rate is responded divided by known outcomes (responded plus confirmed no response), rounded down. With no known outcomes there is no rate. Below 100 known outcomes the page warns that the sample is small.

Filter by applied date (both ends included), positioning and role family. A date filter leaves out applications with no applied date. `(none recorded)` finds applications without a positioning. Select a count to list its applications, then **Details** to edit one. Your filters stay, and the counts update. Viewing the report changes no files.

## Board columns

Drag a card to record a change. Every card has a star: starred cards come first in their column.

- **Offer** holds recorded offers. They still count as **In play**. The column is narrow while it is empty.
- **Closed** holds rejected, withdrawn and expired applications, and **No response** as its own group. Select the title to open it. You can drop a card on either group while it is folded.

## Follow-up reminders

Use **Set date** in Today or the detail panel to choose a follow-up after applying or interviewing. Your date replaces the automatic day 15 reminder. For a scheduled interview, pick a date after the interview. A due follow-up appears once, even if the interview still needs an outcome.

- **Snooze** moves a reminder to a later date. A reminder snoozed to Friday returns on Friday.
- **Dismiss** hides the reminder for the current stage. You can set another date at any time. The application stays active and its response category stays the same.
- A new stage clears the old reminder. An upcoming interview takes priority. Closed applications and confirmed no responses have no reminders.

The app saves dates and dismissals in `applications/reminders.json` in your data folder. Reminders survive restarts and rescans. They never send messages, change calendar events or edit interview dates.

## Application timeline

Open an application from **Board** or **Today** and scroll to **Timeline**. Entries run from oldest to newest. Older applications show known tracker dates, with missing dates listed last as **Date unknown**. A scheduled interview stays a schedule even after its date passes.

Dashboard edits and CLI CV assignments record what changed and when. A reschedule shows both dates. Use **Add note** to record a conversation or decision. The date defaults to today and can be changed to an earlier day. Notes are plain text and leave comments, reminders, interview dates and reports unchanged.

History and notes are stored per application in `applications/.timeline/` in your data folder. Include this folder in backups. Restarting, opening an application and rescanning add no entries. The tracker and reminders still determine the current state.

## Tracker

Each row records the furthest **stage** reached, with a date per stage: `no_response`, `screen_reject`, `assessment`, `recruiter_call`, `technical_interview`, `final_round`, `offer`. Set it from the dashboard dropdown when something happens. `tracker.json` is the source; `tracker.md` is an export.

A submitted application stays in **Applied** and **In play** while you wait. For an application sent on March 1, the card shows **Waiting** through March 15 and **Follow-up due** on March 16. A missing application date shows **Check date**. A scan preserves the recorded date, status and stage, even when they conflict. Review flagged cards in the detail panel.

Use **No response**, in the **Closed** column, only if you have received no reply. This removes the row from **In play**. A late recruiter call replaces that outcome and returns the application to **Interview**. If feedback stops after an interview, keep the furthest stage. Closing an application preserves that stage.

The report counts only rows marked applied. The response rate divides replies (including screening rejections) by replies plus confirmed no responses. Missing or invalid stages and a no-response record that contradicts a recorded reply appear under **unknown**. They do not affect the rate. Use `--missing` to find them.

A row links the CV you sent, and only that: the tracker never guesses it from file names. Every application that went out (past draft, or marked applied) needs one. The dashboard marks rows without it as **No CV assigned** and counts them; pick the CV in the row's detail panel. From the command line:

```bash
npm run applications:cv -- list <row-id>                       # the files in the company folder, numbered
npm run applications:cv -- set <row-id> <N|path> --applied     # store the CV and mark the row applied
npm run applications:cv -- missing                             # applied rows without a CV
```

The `mark-sent` skill does this for you when you say you applied: it uses the CV you sent from the CV app, or asks which file it was. Add `--json` for machine output; the scan lines then go to stderr.

**Delete draft** in a row's detail panel removes a draft you did not apply to. Its job file moves to `applications/.deleted/<company>/job/`; move it back and rescan to undo (your comments and star are lost). The saved job, its fit, gaps and CV drafts stay, so the CV app still shows it.

The report is a hint at this sample size and never changes the bank.

## Interview preparation

Choose **Prepare** on Today, or **Prepare for the interview** in the board's banner or an application's details. All three open the same page, and **Back** returns to where you were. The page shows:

- the interview date, the saved JD, the CV you assigned, the preparation pack, and the Stories and Gaps for this JD;
- what to do when something is missing. A missing JD, CV or bank never hides the other parts.

Opening the page writes nothing. **Generate pack** makes `applications/<slug>/interview-packs/<role-slug>/v1.md` from the job and the bank, or keeps the pack that is there. **Copy prompt** gives your agent the text to fill it. You can prepare without a CV: the page never picks one for you, even when there is only one file.

After the interview:

- **Add feedback note** puts a dated note in the timeline and changes nothing else.
- **Schedule next round** sets the type and date. It never lowers the furthest stage.
- **Record offer** and **Close application** record the outcome. A past date alone never does.
- **Follow-up** has the same reminder controls as Today.

Stories and Gaps come from the same rules as the pack. With Bank v3 they use the job's current fit check, or shared words when there is none. With Bank v2 the Stories are those a new pack would list, and the Gaps come from the job's current fit check.

From the command line: `npm run --silent applications:prep -- init --row-id <id>`. The [`interview-prep`](skills/interview-prep/SKILL.md) skill fills the pack.

The pack lists the requirements from the saved job in `jobs/` (the list `job-reqs` makes, must and nice) when there is one for this posting; otherwise it quotes the job description's headings.

With Bank v3 the pack shows the facts for each requirement, the gaps and the stories to tell. The facts come from the job's current fit check, or from shared words when there is none.

## Layout

| Path | What |
| --- | --- |
| `src/tracker.ts` | tracker.json: rows, CV rules, CV candidates |
| `src/scan.ts` | The scan: rows from job folders, preserved user state, tracker.md |
| `src/cv-link.ts` | List, set and clear a row's CV |
| `src/history.ts`, `src/timeline.ts` | Local event storage and timeline display order |
| `src/reminders.ts` | Local follow-up dates and dismissals by tracker row ID |
| `src/backlog.ts` | Fit, posting date and availability of saved JDs; backlog filters and order |
| `src/report.ts` | Outcome counts, filters and the CLI report |
| `src/prep.ts` | Interview prep packs, from `@career/core`'s bank reader and saved jobs |
| `src/prep-v3.ts` | The Bank v3 pack: facts per requirement, gaps and stories |
| `src/interview.ts` | What the interview preparation page shows for one application |
| `src/server.ts`, `web/index.html` | Dashboard server and page |
| `src/availability.ts` | Whether a posting is still open |
| `src/cli.ts` | The commands behind the `npm run applications*` scripts |
| `skills/` | `applications-tracker`, `interview-prep` (linked from `packages/core/skills`) |
