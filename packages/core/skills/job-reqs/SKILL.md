---
name: job-reqs
description: Make the requirement list of a job from its job description file, show the job file, where the original posting and the list found are kept apart, and let the user fix wrong lines. job-fit rates this list. Use after job-create-jd, or when the user asks for a job's requirements or wants to fix them. Step 1b–2 of the apply flow.
---

# Job requirements

Save the job description file as a job in `jobs/` of the data folder, make its requirement list (R1, R2 …), and show it with a link to the job file. The user checks the list and fixes wrong lines. The fit (strong / partial / gap per line) is the next skill, `job-fit`.

The list is made by code, not by you: the job's first check (`jobs check`) reads the posting with the rules in `job-fit/rules.md`. Do not write the first list yourself.

Run commands from career-suite: `npm run --silent jobs -- <command>`; with no command, it prints its usage.

First run `npm run --silent data-root -- --json`: if `state` is not `ok`, follow "First, find the data folder" in the `apply` skill.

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
   - **Requirements found.** Two short tables, **Must-have** and **Nice-to-have**, with columns id and requirement, in list order. Then, not rated, one line each (from `job` in the output of `jobs check` or `jobs show`): the duties (`duties`), the role's stack (`roleStack`) and the company's stack (`companyStack`). Say that the role's stack is the one that counts for this job.
   - **Interview process.** The steps in `job.interview`, in order; an empty list means the posting describes none: say so. If a step tests something the list has only as nice, say that it weighs more than "nice" for preparation, but do not change must/nice for it.
   - A job with no `interview` field, or with one mixed `stack`, was checked before these were kept: offer `jobs context <JOB-id> --json`. It reads the duties, stacks and interview steps again, and leaves the requirements and the fit as they are.
   - Say that the list was made by the check's model call, not by you.
   - **Check the list against the posting.** Go through the quoted requirement sections line by line. Say, in one short line each, before you ask:
     - a posting line with no requirement line (for example "experience with X is a plus, not a must" left out, or kept only under a stack);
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
