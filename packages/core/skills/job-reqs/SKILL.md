---
name: job-reqs
description: Make the requirement list of a job from its job description file, show the job file, where the original posting and the list found are kept apart, and let the user fix wrong lines. job-fit rates this list. Use after job-create-jd, or when the user asks for a job's requirements or wants to fix them. Step 1b–2 of the apply flow.
---

# Job requirements

Save the job description file as a job in `jobs/` of the data folder, make its requirement list (R1, R2 …), and show it with a link to the job file. The user checks the list and fixes wrong lines. The fit (strong / partial / gap per line) is the next skill, `job-fit`.

The list is made by code, not by you: the job's first check (`jobs check`) reads the posting with the rules in `job-fit/rules.md`. Do not write the first list yourself.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run commands from career-suite. They find the data folder themselves.

```
npm run --silent jobs -- save <JD file> --title T --company C [--url U] --json
npm run --silent jobs -- check <JOB-id> --json
npm run --silent jobs -- show <JOB-id> --json
npm run --silent jobs -- requirements <JOB-id> --set <file.json> --json
npm run --silent jobs -- list --json
```

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes.

## Steps

1. **Find the JD file.** Always save the job from the JD file, never from a link. Use the file `job-create-jd` just wrote, or the one the user names (`<data folder>/applications/<company-slug>/job/<Title> at <Company>.md`). No JD file yet: run `job-create-jd` first.
2. **Save the job.** Run `jobs save "<JD file>" --title "<Title>" --company "<Company>" --url "<line 2 of the JD file>" --json`. Leave out `--url` when line 2 is `Source: user-provided text`. It prints `{created, job}`.
   - `created: false`: this link or text was saved before. Say so and use that job. Its text is the one saved then, not this JD file: if `job.posting` does not start like the JD file, say so in one line (the check reads the old text) and show both links. If it has `requirements` already, go to step 4.
   - The job file is `<data folder>/jobs/<JOB-id>.md`. It has two parts: `# Original posting` (a copy of the JD file, word for word; the check reads only this) and, after the first check, `# Requirements found by the check`.
3. **Make the list.** Run `jobs check <JOB-id> --json`. It takes a minute or two; say so before you start. The first check reads the posting, writes the list into the job file, and also rates each line (it writes the fit and the gap files that `job-fit` shows). Do not show the ratings here.
   If the check says the text is not a job posting, stop: the JD file is wrong. Go back to `job-create-jd`.
4. **Show the posting and the list.** Two parts, with these headings, so the user can compare them line by line:
   - First a link to the job file: a Markdown link with the absolute path. Say that it holds both parts below, one under the other.
   - **Original posting.** Quote the posting's requirement sections word for word from the job file's `# Original posting` (for example "Must-have", "Nice to have", "About you"), with their headings. Do not quote duties, benefits or company text.
   - **Requirements found.** Two short tables, **Must-have** and **Nice-to-have**, with columns id and requirement, in list order. Then one line for the duties and one for the stack the posting names without asking for them (`context` in the check's output, or `job.duties` / `job.stack` from `jobs show`): they are not rated.
   - Say that the list was made by the check's model call, not by you.
   - **Check the list against the posting.** Go through the quoted requirement sections line by line. Say, in one short line each, before you ask:
     - a posting line with no requirement line (for example "experience with X is a plus, not a must" left out, or kept only under stack);
     - two lines the posting gives as alternatives ("a degree, or instead work experience") that became two separate musts;
     - a line marked must that the posting marks optional, or the other way round.
     Suggest the fix (a new nice line, one merged line), but change nothing yet. If you find nothing, say so.
   - Ask: "Is this list right? Tell me lines that are wrong or missing, or must/nice that is wrong."
5. **Fix lines, only if the user asks.** Write the whole new list to a JSON file in your scratch folder and run `jobs requirements <JOB-id> --set <file> --json`:
   ```json
   [{"id": "R1", "requirement": "Python, 3+ years"}, {"id": "R3", "requirement": "Kubernetes", "need": "nice"}, {"requirement": "German, B2"}]
   ```
   - Keep the id of every line that stays, also when its text changes, so its gap file stays.
   - Leave out the lines the user drops. Give new lines no id; the command gives them the next free R number.
   - `need` is `must` (the default) or `nice`. A line is nice only when the posting marks it optional.
   - A requirement is only what the posting asks of the candidate. Never add a duty, a perk, or a technology the posting only says the team uses. If the user asks for one, say why in one line and ask again.
   Show the new list and the link again. Say that the fit is now old, and `job-fit` checks it again.
6. **Done** when the user says the list is right. Hand over to `job-fit` with the job id.

## Rules

- Never edit the job file by hand; only through the commands. Never change the posting text in it.
- Never delete a saved job, gap or fit file.
- Do not commit in the data folder unless the user asks.
