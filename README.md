# Career Suite

**Your whole career, remembered. Your words, your machine.**

Career Suite is your career memory: a private, checked Evidence Bank of everything you have done, kept on your own computer. Save each fact once, whenever you remember it. Then use it for a tailored CV, a brag book for your next review, your own reflections, or a learning plan.

It is free, open source, and made for anyone who needs to show their own track record.

![The Evidence Bank page with made-up data: a list of facts, and one fact with its approved wordings, job and evidence.](docs/images/evidence-bank.png)

## The problem

- Your track record is scattered across old CVs, review forms, chat threads and your memory.
- After 20+ years of work, you can't recall every fact you need when it matters.
- A win comes back to you at a random moment, and there is nowhere to keep it.
- You retype the same facts for every CV, review and bio, and AI tools inflate them.

## The Evidence Bank

The bank is the product. It holds:

- **Facts you checked.** Each fact (a Claim) is confirmed by you and backed by your own account of what happened (a Note).
- **Your words.** You approve the exact wordings each fact may appear in.
- **Your history.** Facts are kept by job and project, with longer Stories for interviews and reviews.

You build it from what you have: an old CV, or an interview with your AI agent. Nothing goes in without your yes.

## Tools that read the bank

Every tool reads from the one bank. None keeps its own copy of your facts.

| Tool | What it does | Status |
| --- | --- | --- |
| **CV** | A CV for each job, picked from your approved wordings and checked line by line. Export as PDF and DOCX. | Works today |
| **Gap Checker** | Paste a job. See each requirement rated strong, partial or gap, with the facts behind it. | Works today |
| **Applications** | Every job by stage, the exact CV you sent, and interview prep from your Stories. | Works today |
| **Self Education** | A library of books, courses and projects to close your gaps. | Works today |
| **Quick capture** | Save a memory in seconds, then review it into a checked fact. | Next |
| **Brag book** | Your results from a chosen period, for a review or promotion case. | Planned |
| **Reflections** | Regular look-backs that cite what you did and what you learned. | Planned |
| **AI assistant connector** | Let the AI assistant you already use answer from your approved facts. | Planned |

## Why you can trust it

- **Facts strict, wording flexible.** An output may reword a fact but never say more than it.
- **You approve.** Nothing enters the bank, and nothing goes out, without your yes.
- **Checked twice.** Code checks exact facts such as dates and numbers. A second AI model flags any line that says more than the facts it cites.
- **Measured.** In the latest eval on 12 real job postings, fit reports made 0 citations to facts that don't exist, out of 790. With the large model, 98% of lines stayed faithful to the facts they cite. Details: [Gap Checker eval](apps/gap-checker/README.md#eval).

## Your data stays yours

- Your bank is a folder of plain Markdown files on your computer, outside this repo. You can read, back up or delete it.
- There is no Career Suite server, and nothing is uploaded to one.
- The only data that leaves your computer is the text of each AI task (for example a job description and the facts used for it), sent to the AI model you use.
- Coming: a fully local model mode, and per-tool access so each tool sees only the facts it needs.

## Get started

Career Suite is early, built by one person, and tested on macOS only. The data format and commands can still change.

You need:

- Node 22.18 or newer
- [Claude Code](https://claude.com/claude-code), signed in. Other AI providers are on the roadmap.
- For PDF and DOCX export only: [uv](https://docs.astral.sh/uv/), LibreOffice, poppler and the IBM Plex Serif font

Install, make a data folder outside every git repo, and open the home page at http://127.0.0.1:5170:

```bash
npm install
(cd tools/cv-render && uv sync)    # only for PDF and DOCX export
npm run bank -- init ~/career-data
echo ~/career-data > .career-data
npm start
```

### Your first session

The bank starts empty. There is no demo data: invented facts would show nothing about you. Open Claude Code in this folder and start in one of two ways:

1. **From a CV or any text about yourself.** Say "Build my bank from this CV" and give the file, link or text. Claude Code lists what it found, asks about what is missing, and saves your facts after you say yes.
2. **From a job you want.** Say "I want to apply for this job" and give the posting. Claude Code sees the bank is empty and interviews you first.

Then approve a wording for each fact. After that, ask for a fit check or a CV, or open the tools on the home page.

## What's next

- **Next: early access, bank first.** Quick capture, a review queue, a bank health view, a first-session CV import, and any AI provider with your own key.
- **Later: any professional.** A brag book, reflections, an AI assistant connector, per-tool access, a fully local model mode, and a desktop installer.

The full roadmap is in [issue #29](../../issues/29).

## Try it and tell me

Early access is open. Build your bank from your last CV, add to it as you go, and [open an issue](../../issues) about where you got stuck or what made you stop.

Developers: see [CONTRIBUTING.md](CONTRIBUTING.md) for the repo layout, development and how personal data is kept out of commits.

## License

MIT. See [LICENSE](LICENSE).
