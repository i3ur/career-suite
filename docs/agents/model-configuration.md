# Handoff for model configuration

The CV app uses Option A, direct task settings. See [Choose models and reasoning effort](../../apps/cv/README.md#choose-models-and-reasoning-effort) for the available settings and commands. The examples below record the layouts considered, and the first section names files as they were then: the writer, editor and judge now live in `apps/cv/src/v3/models.ts`.

## Behaviour before configuration

- `apps/cv/src/draft.ts` resolves one model for both calls in `apps/cv/src/summary.ts`. An explicit draft model wins over `CV_SUMMARY_MODEL`, then `REVIEW_MODEL`, then Claude Opus. The writer uses high effort. The editor uses the structured caller's medium default.
- `apps/cv/src/review.ts` accepts GPT or Claude via an explicit review model. Its `REVIEW_MODEL` environment setting currently accepts Claude only. Check `critique-run.ts` before widening that shared default. The factual review remains part of the approval workflow.
- `apps/cv/scripts/compare-summary.ts` previews drafts without saving revisions. Its optional `--judge` uses the writer model. Its optional `--evaluator` sends the posting and one plain-text summary per fresh call to `apps/cv/src/summary-evaluation.ts`. The two independent readings are advisory. Keep them out of approval and automatic rewriting.
- `services/gap-checker/src/structured.ts` supports Claude and two GPT IDs. `codex-cli.ts` uses signed-in, ephemeral Codex sessions. Claude follows `GAP_MODE`. Gap reports have their own Claude-only model list in `models.ts` and use `GAP_MODEL`. Preserve that distinction until the report path supports more providers.
- The trial used `gpt-6.3-astra` for both passes and factual review, with `gpt-6.2-sol` as reader. The reader would continue with both versions of all three examples. The editor sometimes omitted a directly relevant skill. These trials alone do not establish a better default.

## Where to store settings

| Option | Advantage | Trade-off |
| --- | --- | --- |
| Environment variables | Works with existing shell and deployment settings | Hard to see every task's settings together |
| One file per app | Each app owns its settings | Shared settings can drift across apps |
| One shared private file | Compare and change tasks in one place | Needs a shared reader and validation for each app |

The three examples below express the same choices in a shared `<CAREER_DATA>/models.toml` file. The Gap Checker entry illustrates possible future scope.

## Three layouts for a shared file

### A. Direct task settings

Each task declares its model and effort. This is easiest to read in isolation. Switching several tasks to a different model requires editing each entry.

```toml
[cv.summary.writer]
model = "gpt-6.3-astra"
effort = "high"

[cv.summary.editor]
model = "gpt-6.3-astra"
effort = "medium"

[cv.summary.evaluator]
model = "gpt-6.2-sol"
effort = "medium"

[cv.review]
model = "claude-opus-5-5"
effort = "medium"

[gap_checker.report]
model = "claude-opus-5-5"
effort = "medium"
```

### B. Named model profiles

Define each model and effort combination once, then assign tasks to profiles. Changing a profile updates every task that uses it. Readers must look up the profile to see the effective settings. Validate that every referenced profile exists.

```toml
[profiles.writer]
model = "gpt-6.3-astra"
effort = "high"

[profiles.editor]
model = "gpt-6.3-astra"
effort = "medium"

[profiles.evaluator]
model = "gpt-6.2-sol"
effort = "medium"

[profiles.judge]
model = "claude-opus-5-5"
effort = "medium"

[tasks]
"cv.summary.writer" = "writer"
"cv.summary.editor" = "editor"
"cv.summary.evaluator" = "evaluator"
"cv.review" = "judge"
"gap_checker.report" = "judge"
```

### C. Shared defaults with task overrides

Each task inherits model and effort independently. The editor inherits both defaults, so it needs no entry. The writer changes only effort. Changing a default affects every task that inherits it.

```toml
[defaults]
model = "gpt-6.3-astra"
effort = "medium"

[cv.summary.writer]
effort = "high"

[cv.summary.evaluator]
model = "gpt-6.2-sol"

[cv.review]
model = "claude-opus-5-5"

[gap_checker.report]
model = "claude-opus-5-5"
```

## Decisions for the CV implementation

The file contains model and effort settings. Provider connections and credentials follow the existing CLI and environment settings. With a configuration file, the preview judge uses the factual review settings. Evaluator settings apply when you request evaluation.

## Implementation and verification

1. Read the root and relevant package AGENTS.md files. Register the optional path in `packages/core/src/data-folder.ts`. Resolve settings at runtime. Keep private files and example outputs out of Git.
2. Resolve model and effort independently. Explicit CLI or request settings take precedence, followed by task-specific environment settings, the settings under the task in the file, and the existing fallbacks. Preserve existing behaviour without a file, including the draft model override covering both calls. Validate unknown tasks, unsupported models and effort levels.
3. Pass resolved settings to each call. Check model and effort in the existing optional call log. Keep prompts, citation validation and review gates intact.
4. Test precedence, missing and malformed files, mixed providers, separate writer and editor settings, and evaluator isolation with synthetic data. Run `npm run check`. Typecheck the comparison script separately because app scripts are outside the root TypeScript project.
5. For a live preview see `apps/cv/README.md`. Compare the same jobs and prompts. Inspect which evidence survives, alongside the reader's takeaway. `npm run cv:review-eval` checks the factual review on a synthetic CV. Revalidate the factual judge before changing its default.
