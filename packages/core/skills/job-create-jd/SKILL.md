---
name: job-create-jd
description: Save a job opening (a link or pasted text) as a job description file, applications/<company-slug>/job/<Title> at <Company>.md in the data folder, and give the user a link to it. Use when the user gives a job posting, says they found an opening, or asks to save or create a JD file. Step 1a of the apply flow; job-reqs comes next.
---

# Create the job description file

Write the posting, in the employer's words, to one Markdown file in the data folder. Then give the user a link to it. The file is the source for the next step (`job-reqs`) and for later steps (CV, letter, interview prep). Do not summarize it, tailor it, or drop requirements.

The user is not a native English speaker. Use plain, short sentences. Ask about facts, never about English wording.

Run commands from career-suite. They find the data folder themselves.

You get the posting text yourself. You need the employer's exact words, so never use a tool that summarizes or rewrites the page; download the raw page instead. Do not save a job from its link (`jobs save <URL>`): that page reader cannot read the many job pages that need a browser.

## First, find the data folder

Run `npm run --silent data-root -- --json` and read `state`:

- `ok`: go on; `path` is the data folder.
- `no-folder`: career-suite does not know a data folder. Say so in one line. Ask if the user already has one (career-data); if yes, offer to write its path into `.career-data` in career-suite (ask first) or to set `CAREER_DATA`. If no, offer `npm run bank -- init <DIR>` (for example `~/work/career-data`) to make a new one.
- `folder-missing`: the path in `.career-data` or `CAREER_DATA` (see `source`) does not exist. Show the path and ask for the right one.
- `no-bank` or `bad-bank`: show `message`. Offer `bank init` in a new folder; never write into the old one.

Do not go on until the state is `ok`. Never make a data folder or write `.career-data` without the user's yes.

## Inputs

| Mode | Needed | Optional |
| --- | --- | --- |
| Link | the posting URL | company, role title (else from the page) |
| Text | the pasted posting | company, role title, the posting's URL |

- No company: take it from the posting (the employer's name, the careers domain). If it is not clear, ask once.
- If the user names a different company than the employer on the posting, use the employer on the posting, unless the user says otherwise.
- Text with no URL: ask once for the link to the posting. Go on without one only when the user says there is none.

## Steps

1. **Get the full text.**
   - Link: remove tracking parameters (`utm_*`, `refId`, `trackingId`, `trk`), then download the raw page into your scratch folder (`curl -sSL -A "Mozilla/5.0" -o <scratch>/page.html <URL>`).
   - Look first for the page's `JobPosting` data: a `<script type="application/ld+json">` block. Its `description` is the posting as HTML (often HTML-escaped): turn it into text, keep every word. `title`, `datePosted`, `employmentType`, `jobLocation` and `identifier` give the fact lines.
   - No `JobPosting` data: take the posting's text from the page's HTML.
   - The page is built in the browser (Greenhouse, Lever, Ashby, Workday, Personio, SmartRecruiters) and the raw page has little text: try the board's public job API, then open the page in a browser if you have one and read its text.
   - The posting is on a job site (LinkedIn, Indeed, Hitmarker, StepStone): use the employer's own careers link when you can find it; else keep the job site's link on line 2.
   - The page says the job is filled or expired, or shows only a stub: look for the same posting (same job ID or title) on job sites or in a web archive. Say where the text came from.
   - Behind a login, or no full text anywhere: say so in one line and ask the user to paste the posting. Do not invent sections. Do not try to get round a login.
   - Text: use the pasted text as it is. Take the title, the facts (job ID, location, team) and any URL from it.
2. **Find the path.** `<data folder>/applications/<company-slug>/job/<Title> at <Company>.md`
   - `<company-slug>`: lower case, words joined by hyphens (`king`, `black-forest-labs`). Use the folder that exists already for this company, if there is one.
   - `<Title>`: the official role title from the posting. Remove page suffixes like `| Careers` or `in Berlin, Germany`. Replace `/` and `\` with ` - `. Remove `:` `*` `?` `"` `<` `>` `|`.
   - If the file exists: compare it with the new text and say in a few lines what is different. Ask which of three:
     - **keep** the existing file and use it (the best choice when it is the same posting from the employer's own page, and the new text is from a job site);
     - **overwrite** it;
     - **archive** the old one under `job/archive/` and write the new one.
     Never overwrite without a yes. Look in `applications/<company-slug>/job/` before you write; the same job can come from a job site and from the employer's page.
3. **Write the file.** Format:

   ```markdown
   <Role Title>[ — team or subtitle, if the posting has one]

   <the posting's URL, or "Source: user-provided text">

   Job ID: …
   Location: …
   Department: …

   <intro paragraphs from the posting>

   ## <section heading from the posting>
   - bullet
   ```

   - Line 1 is the title. Line 2 is the clean URL; `Source: user-provided text` only when the user said there is no link.
   - The fact lines (Job ID, Location, …) only when the posting has them. If the employer's page says the job is filled, add `Status: Filled (careers page as of <today>)`.
   - Use `##` for each section of the posting, with the employer's heading. Give every block of requirements its own heading; make a label line ("What you bring:") a `###` heading. A block of requirements with no heading in the posting ("We're looking for someone with …") gets `## About you`; say so in the result.
   - Write every list item as `- ` (also `•` and numbered lists).
   - Keep salary, legal, equal-opportunity and privacy text.
   - Light cleanup only: broken lines, HTML remains, double blank lines. Never reword a requirement, never add a skill or a keyword.
   - Create `applications/<company-slug>/job/` when it is missing. Never edit `applications/tracker.md` or `tracker.json`.
4. **Show the result.** Give a link to the file: a Markdown link with the absolute path, spaces written as `%20`, for example `[Senior Engineer at Acme.md](/Users/me/work/career-data/applications/acme/job/Senior%20Engineer%20at%20Acme.md)`. Under it, one line each: link or text mode, the source URL (or user-provided text), and any problem (filled job, missing sections, text from a copy on another site).
5. **Done** when the file is written and the user has the link. Next is `job-reqs` with this file.

## Check before you finish

- The file is at `applications/<company-slug>/job/<Title> at <Company>.md`.
- It has the duties and the requirements, not only text about the company.
- Line 2 has the source.
- Nothing is invented: no requirement, skill or benefit the posting does not have.
- The headings are the posting's, not a template's.

Do not commit in the data folder unless the user asks.
