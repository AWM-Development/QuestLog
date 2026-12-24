# T-193 — Executor usage budget guard

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-193-executor-usage-budget-guard
**Diff:** budget guard module, shift file shape, usage-capture fixes, `budget.json`, routine and docs
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

`pnpm --filter @questlog/core budget-check` says whether a shift may start or continue, from the mode caps in `Docs/tickets/budget.json`, counting the orchestrator's and every subagent's spend since the shift started.

## Test evidence

```
pnpm lint       9 successful, 9 total
pnpm typecheck  9 successful, 9 total
pnpm build      4 successful, 4 total
core            Test Files 37 passed (37)   Tests 422 passed (422)
observability   Test Files 11 passed (11)   Tests 54 passed (54)

$ pnpm --filter @questlog/core budget-check
BUDGET_OK 0.00/15 USD, 0/4 tickets, mode trial    (0.45s)
```

```
$ pnpm exec vitest run usage-capture
 ✓ |core| src/usage-capture/pricing.test.ts (7 tests) 2ms
 ✓ |core| src/usage-capture/artifact.test.ts (3 tests) 2ms
 ✓ |core| src/usage-capture/usage-summary.test.ts (10 tests) 3ms
 ✓ |core| src/usage-capture/runner-adapter.test.ts (3 tests) 3ms
 ✓ |core| src/usage-capture/capture-usage.test.ts (11 tests) 13ms
 ✓ |core| src/usage-capture/budget-guard.test.ts (26 tests) 52ms
 Test Files  6 passed (6)
      Tests  60 passed (60)
```

Red first: the two new assertions on existing files failed (`expected 14 to be 7`; missing `listSubagentTranscripts`) and `budget-guard.test.ts` could not import its module.

Against two real local sessions through a temporary shift file (0.5s and 0.6s): one gave `BUDGET_EXHAUSTED: spent 61.33 of 15 USD`, this one gave `BUDGET_EXHAUSTED: no price for model claude-haiku-5-5, claude-opus-5-6, claude-sonnet-5-6`.

## Exit condition check

- Under cap, over cap naming spend and cap, ticket cap alone, ignored artifacts: `budget-guard.test.ts`.
- One orchestrator and two subagent transcripts, and both sides of the holiday cutoff: same file.
- CLI entry function, exit code and printed line: `runBudgetCheckCli` tests.
- Real `cost-reports/` run: pasted above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture was skipped for this ticket. Item 2's `dailyUsdCap` shape is replaced by items 5 and 6.

**Retry log:** 2 retries: 1 environment_setup (`tsx` is not installed in `packages/core`, so the script calls `apps/server`'s copy), 1 mechanical_lint_typecheck (missing vitest import).

## Anything Alex must decide

- **A real shift stops on its first check until prices are added.** Only Sonnet 5 has a rate in `pricing.ts`. Anthropic's pricing page on 2026-12-24, per MTok (input / 5m write / 1h write / cache read / output): Opus 5.6 $4 / $5 / $8 / $0.20 / $20; Sonnet 5.6 $2 / $2.50 / $4 / $0.10 / $10; Haiku 5.5 up to 100K prompt tokens $0.10 / $0.125 / $0.20 / $0.01 / $0.50, above that $0.50 / $0.625 / $1 / $0.05 / $2.50.
- The same page says Sonnet 5 stayed at $2 / $10, while `pricing.ts` applies $3 / $15 after 2026-08-31, so it over-reports.
- Usage artifacts are still priced at Sonnet 5 rates whatever the model.
- The caps in `budget.json` are the mandate's starting guesses, to be calibrated after the trial shifts.
- The shifts-per-day and spacing checks see only artifacts with a `shift_id` in the current checkout. The current nightly executor runs without a shift file, so no daily cap applies to it.
