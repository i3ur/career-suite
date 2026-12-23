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

- **Facts you checked.** Each fact (a Claim) is confirmed by you and backed by your own account of what happened (a Source).
- **Your words.** You approve the exact wordings each fact may appear in.
- **Your history.** Facts are kept by job and project: the problem, your part, the decision and the result.

You build it from what you have: an old CV, or an interview with your AI agent. Nothing goes in without your yes.

## Tools that read the bank

Every tool reads from the one bank. None keeps its own copy of your facts.

| Tool | What it does | Status |
| --- | --- | --- |
| **CV** | A CV for each job, picked from your approved wordings and checked line by line. Export as PDF and DOCX. | Works today |
| **Gap Checker** | Paste a job. See each requirement rated strong, partial or gap, with the facts behind it. | Works today |
| **Applications** | Every job by stage, the exact CV you sent, and interview prep from your facts. | Works today |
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

You can set up and use Career Suite by talking to Claude Code. The CV app also lets you choose which tasks use GPT through a signed-in Codex CLI. [Claude Code](https://claude.com/claude-code) · [CV model settings](apps/cv/README.md#choose-models-and-reasoning-effort)

### 1. Set it up

Open your agent in the folder where you keep your projects, and paste this prompt:

```text
Set up Career Suite for me from https://github.com/i3ur/career-suite.

1. Clone the repo, then read its README.md and AGENTS.md.
2. Check that Node 22.18 or newer is installed. If not, tell me how to install it and wait.
3. Run `npm install`.
4. Make my private data folder at ~/career-data, outside every git repo:
   `npm run bank -- init ~/career-data`, then `echo ~/career-data > .career-data`.
   Check it with `npm run --silent data-root -- --json`. It says `no-bank`
   until I save my first facts; that is expected.
5. Ask me if I want PDF and DOCX export. If yes, check for uv, LibreOffice,
   poppler and the IBM Plex Serif font. Tell me what is missing and how to
   install it, and wait for my yes before you install anything.
   Then run `(cd tools/cv-render && uv sync)`.
6. Start the home page with `npm start` and give me the link.

Tell me what you did after each step.
```

### 2. Build your bank

The bank starts empty. There is no demo data: invented facts would show nothing about you. Open your agent in the `career-suite` folder and paste one of these.

From a CV or any text about yourself (attach the file, or paste the text or a link):

```text
Build my Evidence Bank from this CV. List the facts you found, ask me about
what is missing, and save only the facts I confirm.
```

From a job you want:

```text
I want to apply for this job: <link or text>. My bank is empty, so interview
me first, then check my fit.
```

Then approve how each fact may be worded:

```text
Help me approve a wording for each fact in my bank that has none.
```

### 3. Use it

Ask in your own words. Some prompts to start with:

| You want to | Paste |
| --- | --- |
| Keep a fact you just remembered | `I just remembered something I did: <one line>. Add it to my bank.` |
| See how well you fit a job | `Check my fit for this job: <link>` |
| Get a CV for a job | `Make a CV for this job and show me what the review found.` |
| Prepare for an interview | `Prepare me for my interview for <job>.` |
| Decide what to learn | `What should I learn next?` |

You can also open the home page at http://127.0.0.1:5170 (`npm start`) to browse your bank and use the tools.
To open it from a Chrome toolbar button, load [apps/chrome-extension](apps/chrome-extension) in `chrome://extensions` (Developer mode → Load unpacked). Its Start button needs `npm run extension:install` once (macOS and Linux).

<details>
<summary>Set it up by hand</summary>

You need Node 22.18 or newer and Claude Code, signed in. For PDF and DOCX export: [uv](https://docs.astral.sh/uv/), LibreOffice, poppler and the IBM Plex Serif font.

To use GPT for supported CV tasks, sign in to the Codex CLI and set the model for each task. [CV model settings](apps/cv/README.md#choose-models-and-reasoning-effort)

```bash
git clone https://github.com/i3ur/career-suite && cd career-suite
npm install
(cd tools/cv-render && uv sync)    # only for PDF and DOCX export
npm run bank -- init ~/career-data # your data folder, outside every git repo
echo ~/career-data > .career-data
npm start                          # http://127.0.0.1:5170
```

</details>

## What's next

- **Next: early access, bank first.** Quick capture, a review queue, a bank health view, a first-session CV import, and any AI provider with your own key.
- **Later: any professional.** A brag book, reflections, an AI assistant connector, per-tool access, a fully local model mode, and a desktop installer.

The full roadmap is in [issue #29](../../issues/29).

## Try it and tell me

Early access is open. Build your bank from your last CV, add to it as you go, and [open an issue](../../issues) about where you got stuck or what made you stop.

Developers: see [CONTRIBUTING.md](CONTRIBUTING.md) for the repo layout, development and how personal data is kept out of commits.

## License

MIT. See [LICENSE](LICENSE).
