# Handoff for model configuration

The next task is to let users choose a model and reasoning effort for each CV task. The two-pass summary process is complete. Keep prompt changes and configuration work separate. The user asked to discuss configuration options and has not selected a file format, provider settings or new defaults.

## Current behaviour

- `apps/cv/src/draft.ts` resolves one model for both calls in `apps/cv/src/summary.ts`. An explicit draft model wins over `CV_SUMMARY_MODEL`, then `REVIEW_MODEL`, then Claude Opus. The writer uses high effort. The editor uses the structured caller's medium default.
- `apps/cv/src/review.ts` accepts GPT or Claude via an explicit review model. Its `REVIEW_MODEL` environment setting currently accepts Claude only. Check `critique-run.ts` before widening that shared default. The factual review remains part of the approval workflow.
- `apps/cv/scripts/compare-summary.ts` previews drafts without saving revisions. Its optional `--judge` uses the writer model. Its optional `--evaluator` sends the posting and one plain-text summary per fresh call to `apps/cv/src/summary-evaluation.ts`. The two independent readings are advisory. Keep them out of approval and automatic rewriting.
- `services/gap-checker/src/structured.ts` supports Claude and two GPT IDs. `codex-cli.ts` uses signed-in, ephemeral Codex sessions. Claude follows `GAP_MODE`. Gap reports have their own Claude-only model list in `models.ts` and use `GAP_MODEL`. Preserve that distinction until the report path supports more providers.
- The trial used `gpt-6.3-astra` for both passes and factual review, with `gpt-6.2-sol` as reader. The reader would continue with both versions of all three examples. The editor sometimes omitted a directly relevant skill. These trials alone do not establish a better default.

## Proposed design to discuss

Options were environment variables, per-app files, or a shared private TOML file. Within TOML, direct task settings and named profiles were alternatives to the proposal below. The recommendation was shared defaults with per-task overrides in `<CAREER_DATA>/models.toml`. This example illustrates the syntax only.

```toml
[defaults]
effort = "medium"

[cv.summary.writer]
model = "gpt-6.3-astra"
effort = "high"

[cv.summary.editor]
model = "gpt-6.3-astra"

[cv.summary.evaluator]
model = "gpt-6.2-sol"

[cv.review]
model = "claude-opus-5-5"
```

Decide whether transport belongs in the file now or stays with each provider. Keep credentials outside it. Clarify whether the preview judge should follow the review setting, and whether an evaluator setting merely selects a model when explicitly requested. Preserve opt-in evaluation by default.

## Implementation and verification

1. Read the root and relevant package AGENTS.md files. Register the optional path in `packages/core/src/data-folder.ts`. Resolve settings at runtime. Keep private files and example outputs out of Git.
2. Resolve model and effort independently. Proposed precedence is explicit CLI or request override, environment, task, shared defaults, built-in behaviour. Preserve existing behaviour without a file, including the draft model override covering both calls. Validate unknown tasks, unsupported models and effort levels. Report incompatible settings clearly without switching providers silently.
3. Pass resolved settings to each call. Check model and effort in the existing optional call log. Keep prompts, citation validation and review gates intact.
4. Test precedence, missing and malformed files, mixed providers, separate writer and editor settings, and evaluator isolation with synthetic data. Run `npm run check`. Typecheck the comparison script separately because app scripts are outside the root TypeScript project.
5. For a live preview see `apps/cv/README.md`. Compare the same jobs and prompts. Inspect which evidence survives, alongside the reader's takeaway. The historical `npm run cv:review-eval` needs the external Career Tracker fixtures, including `evals/verdicts.toml`, missing during this trial. Revalidate the factual judge before changing its default.
