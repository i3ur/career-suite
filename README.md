# Career Suite

Career Suite collects your professional facts into one checked **Evidence Bank** on your own computer. Tools use those facts. The first one makes a CV for each job description, where every line comes from a fact you approved.

Words in **bold** are defined in [GLOSSARY.md](GLOSSARY.md).

## What it does today

- **Evidence Bank page.** Browse your **Claims** and what they link to. Edit their **Wordings**. Delete Claims.
- **CV.** Save a **job description (JD)**. See its **Fit**: each **Requirement** rated strong, partial or gap, with the Claims behind it. Make a CV **Draft**, review it, approve it and export it as PDF and DOCX. Learn better Wordings from the CVs you sent.
- **Gap Checker.** A page, plus a small HTTP service and CLI behind it, that checks a JD against your bank and reports the gaps with citations.
- **Applications.** Track the jobs you saved: stages, the CV you sent, interview prep packs and an outcome report, on a local dashboard (`npm run applications`).
- **Self Education.** Keep what you want to learn from: books, links, videos, podcasts, courses and projects. A `learn` CLI, a dashboard and a Chrome extension (`npm run learn`).

You work with it in two ways: a local web page (`npm start`), and an AI agent ([Claude Code](https://claude.com/claude-code)) that runs the steps for you through skills, when you ask in chat.

## How a CV is made

A CV is picked, not written. Every line is an approved Wording of the Claims it cites, word for word. Code and a model check it. Only you approve it. If a fact is missing from the bank, it becomes a new Claim first, from your own words.

```
job description ─► requirements ─► fit (strong / partial / gap)
                                         │
Evidence Bank ─► approved wordings ──────┤
                                         ▼
 1 skeleton ─► 2 pick lines ─► 3 summary ─► 4 review (code check + judge)
                                                │            ▲
                                                │   5 edit ──┘  (each save = new revision)
                                                ▼
        6 you approve ─► 7 export PDF + DOCX ─► 8 you send it ─► 9 mark sent ─► later: learn
```

| # | Step | Who |
| --- | --- | --- |
| 1 | Skeleton: header, education, languages, role headings and dates | code |
| 2 | Pick lines from the bank, guided by the fit | agent |
| 3 | Write the headline and the Professional Summary | model |
| 4 | **Review**: a code check of exact facts, and a **Judge** that flags lines that say more than their Claims | code + model |
| 5 | Edit and review again, until you are happy | agent, on your words |
| 6 | Approve this **Revision** | you |
| 7 | Export PDF and DOCX | code |
| 8 | Send it on the employer's site | you |
| 9 | Mark it sent. Later, your hand edits can become new first Wordings | you |

Commands and details: [apps/cv-letters/README.md](apps/cv-letters/README.md).

## Privacy

Your data stays on your computer, in a **data folder** outside this repo. Nothing is uploaded. The only data that leaves your computer is the text sent to the AI model: JD text, the Claims and Notes used for a fit, CV lines, your Motivation, and any file your AI agent reads when you ask it to.

Keep the data folder in its own private git repo, or in no repo. Never put it inside this one.

## What you need

- macOS. Linux may work, but it is not tested.
- Node 22.18 or newer.
- [Claude Code](https://claude.com/claude-code), signed in. The fit check, the review judge, and the summary call it with `claude -p`.
- For PDF and DOCX export: [uv](https://docs.astral.sh/uv/), LibreOffice (`soffice`), poppler (`pdftotext`) and the IBM Plex Serif font.
- For Applications: [uv](https://docs.astral.sh/uv/) and Python 3.14 (uv installs it).

## Quick start

Install:

```bash
npm install
```

```bash
(cd tools/cv-render && uv sync)
```

Make an empty data folder (outside every git repo) and point Career Suite at it:

```bash
npm run bank -- init ~/career-data
```

```bash
echo ~/career-data > .career-data
```

Check it, then open the home page at http://127.0.0.1:5170:

```bash
npm run --silent data-root -- --json
```

```bash
npm start
```

The bank starts empty. There is no demo data: invented facts would show nothing about you. You build your own with Claude Code. Open it in this folder. There are two ways to start, and in both the `bank-intake` skill asks and you confirm every fact:

1. **You have a CV, a resume or any text about yourself.** Say "Build my bank from this CV" and give the file, the link or the text. Claude Code lists what it found, asks about what is missing, and writes your Roles and Claims after you say yes.
2. **You have a job description.** Say "I want to apply for this job" and give the text, the file or the link. Claude Code sees the bank is empty and interviews you first. It cannot check a fit without your facts.

Then you approve a Wording for each Claim (`bank-wording`). After that the fit, the CV draft and the review work on your data (the `apply` skill, and the page from `npm start`).

## Repo layout

| Folder | What it is |
| --- | --- |
| [home/](home/README.md) | The home page that `npm start` opens. It links every app. |
| [apps/applications/](apps/applications/README.md) | Applications: saved jobs, stages, sent CVs, interview prep, outcome report. Python. |
| [apps/cv-letters/](apps/cv-letters/README.md) | CV: JDs, fit, CV drafts. |
| [apps/evidence-bank/](apps/evidence-bank/) | The Evidence Bank page. |
| [apps/gap-checker/](apps/gap-checker/README.md) | Gap Checker page (Next.js) and its eval, on top of the Gap Checker service. |
| [apps/self-education/](apps/self-education/README.md) | Self Education: a learning library with the `learn` CLI, a dashboard and a Chrome extension. |
| [packages/core/](packages/core/README.md) | The data format and file access every app uses. Also the agent skills. |
| [packages/ui/](packages/ui/README.md) | Shared React components. |
| [services/gap-checker/](services/gap-checker/README.md) | Gap Checker: a JD in, a cited gap report out. |
| [tools/cv-render/](tools/cv-render/README.md) | Python renderer: a CV draft to DOCX and PDF. |

## Development

TypeScript runs directly with `tsx` and `vitest`. There is no build step.

```bash
npm run check
```

This runs the typecheck, the tests, the Gap Checker page's typecheck, and the Python tests of the renderer and Applications.

`npm install` also turns on git hooks that keep personal data out of commits, since this repo is public. They read your name, contacts and employers from your bank, plus any extra words in `<data folder>/public-guard.txt` (one per line, `!word` to allow one). The list itself never enters the repo. `npm run guard -- history` scans every commit the same way. There is no CI, so run it before every commit. Tests use a synthetic bank, never your data.

- [AGENTS.md](AGENTS.md): rules for AI agents that change this repo.
- [GLOSSARY.md](GLOSSARY.md): the words this project uses.
- [docs/adr/](docs/adr/): design decisions and why.

## Status and plans

This is one person's tool, and it is early. The data format and the commands can still change.

Plans:

- Work with other AI agents, not only Claude Code.
- Port Applications from Python to TypeScript, on the shared bank code.

## License

MIT. See [LICENSE](LICENSE).
