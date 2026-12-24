# Contributing

How the repo is built, how to work on it, and how personal data stays out of it. What the product is and how to use it: [README.md](README.md).

## Repo layout

| Folder | What it is |
| --- | --- |
| [home/](home/README.md) | The home page that `npm start` opens. It links every app. |
| [apps/applications/](apps/applications/README.md) | Applications: saved jobs, stages, sent CVs, interview prep, outcome report. |
| [apps/chrome-extension/](apps/chrome-extension/) | Toolbar button that opens or starts the home page. |
| [apps/cv/](apps/cv/README.md) | CV: JDs, fit, CV drafts. How a CV is made, step by step. |
| [apps/evidence-bank/](apps/evidence-bank/) | The Evidence Bank page. |
| [apps/gap-checker/](apps/gap-checker/README.md) | Gap Checker page (at `/gap` on the home screen) and its eval, on top of the Gap Checker service. |
| [apps/self-education/](apps/self-education/README.md) | Self Education: a learning library with the `learn` CLI, a dashboard and a Chrome extension. |
| [packages/core/](packages/core/README.md) | The data format and file access every app uses. Also the agent skills. |
| [packages/ui/](packages/ui/README.md) | Shared React components. |
| [services/gap-checker/](services/gap-checker/README.md) | Gap Checker: a JD in, a cited gap report out. |
| [tools/cv-render/](tools/cv-render/README.md) | Python renderer: a CV draft to DOCX and PDF. |

## Setup

Follow [Get started](README.md#get-started) in the README. To check the data folder Career Suite uses:

```bash
npm run --silent data-root -- --json
```

Use the local web page (`npm start`) or ask Claude Code to run the steps through skills. PDF and DOCX export use LibreOffice (`soffice`) and poppler (`pdftotext`). [Claude Code](https://claude.com/claude-code)

The fit check uses Claude. The CV writer, editor, evaluator, factual review and critique also support GPT through the signed-in Codex CLI. Set their model and reasoning effort in your private `models.toml`. [CV model settings](apps/cv/README.md#choose-models-and-reasoning-effort)

## Development

TypeScript runs directly with `tsx` and `vitest`. There is no build step.

```bash
npm run check
```

This runs the typecheck, the tests, and the Python tests of the renderer. After a change to the bank's schemas, also run `npm run schemas`.

In Claude Code, two hooks (`.claude/settings.json`) add to a session. One blocks Edit and Write on CV files in the data folder. The other keeps a session on its goal when it has one in `.goals/` (local, never commit it): a second model checks each answer against it.

## Keeping personal data out

This repo is public. Your data lives in a data folder outside it: keep that folder in its own private git repo, or in no repo. Never put it inside this one.

`npm install` turns on git hooks that keep personal data out of commits. They read your name, contacts and employers from your bank, plus any extra words in `<data folder>/public-guard.txt` (one per line, `!word` to allow one). The list itself never enters the repo. `npm run guard -- history` scans every commit the same way. There is no CI, so run `npm run check` before every commit. Tests use a synthetic bank, never your data.

GitHub issues are public: write them without data from your bank or job search.

## Docs

- [GLOSSARY.md](GLOSSARY.md): the words this project uses.
- [docs/adr/](docs/adr/): design decisions and why.
- [AGENTS.md](AGENTS.md): rules for AI agents that change this repo.
- Issues and the roadmap: Linear, for the maintainer. What comes next is in the [README](README.md#whats-next). To report a problem or suggest something, [open a GitHub issue](../../issues).
