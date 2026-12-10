# Gap Checker page

Paste a job posting, get a gap report against your own CV evidence. Every claim in the report cites the evidence it comes from; the app must never invent a fact.

This is the Next.js page and the eval. The logic lives in the [Gap Checker service](../../services/gap-checker/README.md).

## Goal

A real, deployed LLM product with real users and measured quality:

- RAG over the user's evidence (pgvector)
- An agent that fetches a posting, extracts requirements, searches evidence, and suggests CV lines
- Evals in CI: requirement recall, citation correctness, invented-claim rate
- Production monitoring: tracing, cost, user feedback
- TypeScript, Next.js, Vercel AI SDK, PostgreSQL, Docker, Kubernetes, GitHub Actions

## Plan

1. **MVP** — Next.js + Vercel AI SDK. Upload CV/evidence, paste a posting, get a cited gap report.
2. **RAG + agent** — Postgres with pgvector; tools: fetch posting URL, extract requirements, search evidence, draft CV lines.
3. **Evals + monitoring** — 20–30 CV/posting test pairs; scores gate merges in GitHub Actions; tracing and thumbs up/down in production.
4. **Delivery** — Docker, Kubernetes (k3s on a small server), deploy from GitHub Actions; 10–20 real users; write-up with numbers.

## Rule

Facts strict, wording flexible: the report may reword evidence, never add facts the evidence does not hold. The invented-claim eval enforces this.

## Run

The logic lives in the Gap Checker service (`services/gap-checker`): it reads the Evidence Bank, fetches postings, writes the report and checks its citations. This app is its page; its API route passes each request on to the service over HTTP (`GAP_SERVICE_URL`, default `http://127.0.0.1:4310`).

From the repo root:

```bash
npm install
npm run gap           # the service; its README lists its settings
npm run gap-checker   # the page, http://localhost:3000
```

Optional settings for the page go in `apps/gap-checker/.env.local` (gitignored; the service reads its own settings, such as `GAP_MODE` and `ANTHROPIC_API_KEY`, where it runs):

- `GAP_SERVICE_URL`: where the service listens. Default `http://127.0.0.1:4310`.
- `MODEL`: the page's default model, `claude-sonnet-5-5` (default) or `claude-opus-5-5`.

The service runs in one of two modes (`GAP_MODE`, set where the service runs):

- **local** (default): reports run through the Claude Code CLI (`claude -p`) on your Claude login. No API key; the key is removed from the CLI's environment so it never bills the API. Needs `claude` on the PATH (or `CLAUDE_CLI`).
- **remote**: reports call the Anthropic API through the Vercel AI SDK. Needs `ANTHROPIC_API_KEY`. This is the mode for a deployed server.

Both use the same prompt, schema and citation check.

Models: **Sonnet 5.5** (default) or **Opus 5.5**, both at medium effort. `MODEL` sets the page's default; the page has a picker to switch per report. On one posting Sonnet took about 17 s and Opus about 50 s; Opus split the posting into more requirements (15 vs 10).

**Posting URLs.** Paste a bare URL and the service fetches it: schema.org `JobPosting` JSON-LD first (Microsoft, Workday, Ashby, Teamtailor embed it even though their pages render in the browser), otherwise the page's visible text (Greenhouse, Amazon). Private and local addresses are refused, redirects are checked hop by hop, and pages are capped at 3 MB. If the text is not one job posting (a job list after a closed role, an error page), the model says so and the app returns an error instead of a report. The page shows what was read.

`npm test` at the repo root runs the eval scoring tests (`test/`; the citation, bank and posting tests live in the service). `npm run gap-checker:check` typechecks this app; `npm run check` includes it.

## Eval

```bash
npm run gap-checker:eval -- --model sonnet --model opus     # one run per model
npm run gap-checker:eval -- --resume eval/local/runs/<run>  # re-score; only missing or changed judgments run
```

Runs each posting in the config through the service, the same path the page takes (local mode, so no API cost), then scores it:

- **invented**: cited IDs not in the bank (the citation check), and **→gap**: strong/partial lines left with no valid claim.
- **faithful**: an Opus 5.5 judge reads each line's reasoning against the bank and the records it cites, and flags added or uncited facts, stronger verbs, dropped hedges, work shown as current at a role that has ended, and verdicts stronger than the evidence (rules from the bank's generation policy). Each line gets a verdict and a short note for spot-checks.
- **recall**: share of hand-labelled requirements the report found, matched by an Opus 5.5 judge.
- time and tokens per report.

Postings, labels and results are personal, so they live in `apps/gap-checker/eval/local/` (gitignored): `config.json` (see `eval/config.example.json`), `labels/<id>.json`, `runs/<run>/`.

### Results (2026-10-23)

12 postings (5 AI, 3 full-stack, 2 Unity, 2 off-profile); recall on 5 of them (77 labelled requirements, 44 must: only stated requirements, not "what you'll do"). Medium effort, local mode. Baseline is one run before the prompt change below; "fixed" is three runs after it, as the pooled rate with the per-run range. Issue counts are per run.

| | Sonnet 5.5 baseline | Sonnet 5.5 fixed (3 runs) | Opus 5.5 baseline | Opus 5.5 fixed (3 runs) |
|---|---|---|---|---|
| Requirements per report | 12.6 | 12.9 | 15.3 | 15.7 |
| Invented citations | 0 / 581 | 1 / 1381 | 0 / 770 | 0 / 2122 |
| **Faithful lines** | **66%** | **81%** (79–82%) | **75%** | **94%** (93–96%) |
| Added / uncited fact | 5 / 26 | 1 / 19 | 4 / 22 | 0 / 5 |
| Stronger verb / dropped hedge | 14 / 7 | 4 / 2 | 13 / 4 | 3 / 0 |
| Guardrail / verdict too strong | 11 / 1 | 5 / 2 | 8 / 2 | 0 / 3 |
| Recall | 96%* | 96% (95–97%) | 100%* | 100% |
| Must recall | 97%* | 98% (98–100%) | 100%* | 100% |
| Time per report | avg 25 s | avg 25 s | avg 48 s | avg 54 s |
| Output tokens per report | ~3.8k | ~3.4k | ~5.8k | ~6.8k |

\* Baseline recall used draft labels.

What the baseline showed:
- The citation check read 0 invented, but a quarter to a third of lines said something their own citations didn't back, mostly facts true elsewhere in the bank but not cited on that line.
- Most guardrail flags were present tense about a role that a guardrail says must not be shown as current.
- Sonnet once returned a report with 1 requirement in 6 s; two retries gave 11.

The fix: the prompt now says every fact in a line comes from a claim that line cites, with nothing added (frequency, quality, scope), the claim's own verb or a weaker one, and past tense unless a claim says the work is current. A found posting with under 3 requirements is retried once (`MIN_REQUIREMENTS`); it did not trigger in 72 reports since.

After the fix the run-to-run spread (3–4 points) is much smaller than the gap between models (13 points), so Opus is the more faithful model on this set. Sonnet still breaks a guardrail a few times per run; Opus did not in three runs. The one invented citation was a guardrail ID that doesn't exist; the citation check removed it.

### Results after the move to the service (2026-11-17)

Same 12 postings and labels, one run per model, through the Gap Checker service on the Bank v2 bank (178 public_cv Claims with their Roles, no Guardrails). The judge's guardrail check became a check that work at an ended Role isn't shown as current; it flagged nothing.

| | Sonnet 5.5 | Opus 5.5 |
|---|---|---|
| Requirements per report | 12.8 | 16.3 |
| Invented citations | 0 / 340 | 0 / 450 |
| **Faithful lines** | **84%** | **98%** |
| Added / uncited fact | 1 / 20 | 0 / 3 |
| Stronger verb / verdict too strong | 5 / 3 | 1 / 0 |
| Recall / must recall | 97% / 100% | 100% / 100% |
| Time per report | avg 17 s | avg 38 s |

Both match or beat the October range. Sonnet failed the CLI's JSON-schema check on 3 of its reports (`error_max_structured_output_retries`); the service now retries once on that error, and the two eval reports it hit came back on the retry.

Caveats: the judge is Opus 5.5, which may favour Opus output; recall is near 100% for both, so these labels don't separate the models; 12 postings and 5 labelled ones are a small set.

The service reads a Bank v2 evidence bank (outside this repo): the public_cv Claims with their wordings, and the Roles they belong to with dates (Bank v2 has no Guardrails; a Role's end date says what is current), sent in one cached prompt. Every cited ID is checked against the bank after generation; unknown IDs are removed and reported, and a match left with no valid claim becomes a gap.
